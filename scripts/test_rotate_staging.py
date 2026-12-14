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
        staging.rotate(sample)
        sql, secret, restart = run.call_args_list
        for call in run.call_args_list:
            self.assertNotIn(sample, str(call.args))
            self.assertTrue(call.kwargs['check'])
        self.assertIn('--flags-file=/dev/stdin', sql.args[0])
        self.assertEqual(json.loads(sql.kwargs['input']), {'--password': sample})
        self.assertIn('--data-file=-', secret.args[0])
        self.assertEqual(secret.kwargs['input'], sample.encode())
        self.assertIn('--update-secrets=PGPASSWORD=pantry-staging-db-password:latest', restart.args[0])
        self.assertTrue(any(arg.startswith('--update-env-vars=ROTATION_ID=') for arg in restart.args[0]))
        health.assert_called_once_with(staging.WEB + '/api/health', timeout=5)

    @patch('rotate_staging.cloud')
    def test_mismatch(self, cloud):
        with patch('getpass.getpass', side_effect=['first', 'second']), self.assertRaises(SystemExit):
            staging.main()
        cloud.assert_not_called()

    @patch('rotate_staging.cloud', side_effect=[None, subprocess.CalledProcessError(1, 'gcloud')])
    def test_no_restart_on_failed_publish(self, cloud):
        with self.assertRaises(subprocess.CalledProcessError):
            staging.rotate('dummy')
        self.assertEqual(cloud.call_count, 2)

    @patch('rotate_staging.cloud')
    @patch('time.sleep')
    @patch('rotate_staging.urlopen', side_effect=lambda *a, **kw: io.BytesIO(b'{"api":"up","database":"down"}'))
    def test_database_down(self, health, sleep, cloud):
        with self.assertRaisesRegex(SystemExit, 'health not confirmed'):
            staging.rotate('dummy')
        self.assertGreater(health.call_count, 1)


if __name__ == '__main__':
    unittest.main()
