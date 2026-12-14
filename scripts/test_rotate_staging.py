import io
import json
import subprocess
import unittest
from unittest.mock import patch

import rotate_staging as staging


class RotationTest(unittest.TestCase):
    @patch('rotate_staging.urlopen', return_value=io.BytesIO(b'{"api":"up","database":"up"}'))
    @patch('subprocess.run')
    def test_rotation(self, run, health):
        sample = ' dummy $"\\! '
        with patch('rotate_staging.check_traffic') as traffic:
            staging.apply_rotation(sample, 'r1')
        traffic.assert_called_once_with('pantry-api-r1')
        sql, secret, restart = run.call_args_list
        for call in run.call_args_list:
            for argument in call.args[0]:
                self.assertNotIn(sample, argument)
            self.assertNotIn(sample, call.kwargs['env'].values())
            self.assertTrue(call.kwargs['check'])
        self.assertIn('--flags-file=/dev/stdin', sql.args[0])
        self.assertEqual(json.loads(sql.kwargs['input']), {'--password': sample})
        self.assertIn('--data-file=-', secret.args[0])
        self.assertEqual(secret.kwargs['input'], sample.encode())
        self.assertIn('--update-secrets=PGPASSWORD=pantry-staging-db-password:latest', restart.args[0])
        self.assertTrue('--revision-suffix=r1' in restart.args[0])
        health.assert_called_once_with(staging.WEB + '/api/health', timeout=5)

    @patch('rotate_staging.cloud')
    def test_mismatch(self, cloud):
        with patch('getpass.getpass', side_effect=['first', 'second']), self.assertRaises(SystemExit):
            staging.main()
        cloud.assert_not_called()

    @patch('rotate_staging.cloud', side_effect=[None, subprocess.CalledProcessError(1, 'gcloud')])
    def test_no_restart_on_failed_publish(self, cloud):
        with self.assertRaises(subprocess.CalledProcessError):
            staging.apply_rotation('dummy', 'r1')
        self.assertEqual(cloud.call_count, 2)

    @patch('rotate_staging.cloud')
    @patch('time.sleep')
    @patch('rotate_staging.urlopen', side_effect=lambda *a, **kw: io.BytesIO(b'{"api":"up","database":"down"}'))
    @patch('rotate_staging.check_traffic')
    def test_database_down(self, traffic, health, sleep, cloud):
        with self.assertRaisesRegex(SystemExit, 'health not confirmed'):
            staging.apply_rotation('dummy', 'r1')
        self.assertGreater(health.call_count, 1)


    @patch('rotate_staging.cloud')
    def test_pinned_traffic(self, cloud):
        cloud.return_value = b'{"status":{"latestReadyRevisionName":"old","traffic":[{"revisionName":"old","percent":100,"latestRevision":true}]}}'
        staging.check_traffic()
        with self.assertRaises(SystemExit):
            staging.check_traffic('new')
        cloud.return_value = cloud.return_value.replace(b'true', b'false')
        with self.assertRaises(SystemExit):
            staging.check_traffic('old')

    @patch('rotate_staging.check_traffic')
    @patch('rotate_staging.cloud')
    @patch('getpass.getpass', return_value='dummy')
    def test_failure_keeps_lock_and_names_step(self, prompt, cloud, traffic):
        failure = subprocess.CalledProcessError(1, ['gcloud', 'sql', 'users', 'set-password'])
        cloud.side_effect = [b'{"etag":"old"}', None, failure]
        with self.assertRaisesRegex(SystemExit, 'sql users set-password failed'):
            staging.main()
        self.assertEqual(cloud.call_count, 3)

    @patch('rotate_staging.check_traffic')
    @patch('rotate_staging.apply_rotation')
    @patch('rotate_staging.cloud')
    def test_racing_lock(self, cloud, apply, traffic):
        cloud.side_effect = [b'{"etag":"old"}', subprocess.CalledProcessError(1, ['gcloud'])]
        with self.assertRaises(subprocess.CalledProcessError):
            staging.rotate('dummy')
        self.assertIn('--etag=old', cloud.call_args.args)
        apply.assert_not_called()

    @patch('rotate_staging.check_traffic')
    @patch('rotate_staging.apply_rotation')
    @patch('rotate_staging.cloud')
    @patch('uuid.uuid4')
    def test_lock_lifecycle(self, uid, cloud, apply, traffic):
        uid.return_value.hex = '1'
        locked = b'{"etag":"new","labels":{"pantry-rotation":"r1"}}'
        cloud.side_effect = [locked, b'{"etag":"old"}', None, locked, None]
        with self.assertRaises(SystemExit):
            staging.rotate('dummy')
        apply.assert_not_called()
        staging.rotate('dummy')
        apply.assert_called_once_with('dummy', 'r1')
        self.assertIn('--etag=new', cloud.call_args.args)
        self.assertIn('--remove-labels=pantry-rotation', cloud.call_args.args)


if __name__ == '__main__':
    unittest.main()
