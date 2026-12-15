import json
import subprocess
import unittest
from unittest.mock import patch

from check_photo_policy import check


RUNTIME = {'role': 'roles/storage.objectUser', 'members': ['serviceAccount:api']}
META = {'role': 'projects/test/roles/pantryBucketMeta', 'members': ['serviceAccount:deploy']}
PERMISSIONS = ['storage.buckets.get', 'storage.buckets.getIamPolicy']


@patch('subprocess.check_output')
class PolicyTest(unittest.TestCase):
    def test_runtime_only(self, cloud):
        check({'bindings': [RUNTIME]}, 'test', 'api')
        cloud.assert_not_called()

    def test_metadata_reader(self, cloud):
        cloud.return_value = json.dumps({'name': META['role'], 'includedPermissions': PERMISSIONS})
        for bindings in ([META, RUNTIME], [RUNTIME, META]):
            check({'bindings': bindings}, 'test', 'api')
        self.assertEqual(cloud.call_count, 2)

    def test_unexpected_grants(self, cloud):
        for bindings in ([], [META], [RUNTIME, RUNTIME], [RUNTIME, META, META],
                         [RUNTIME, dict(META, condition={'expression': 'true'})],
                         [RUNTIME, dict(META, members=[])],
                         *([RUNTIME, dict(META, members=[member])] for member in
                           ('allUsers', 'user:a', 'group:b', 'principalSet://iam.googleapis.com/example')),
                         [RUNTIME, dict(META, role='roles/storage.objectViewer')],
                         [dict(RUNTIME, members=['serviceAccount:api', 'serviceAccount:other'])]):
            with self.subTest(bindings=bindings), self.assertRaises(SystemExit):
                check({'bindings': bindings}, 'test', 'api')
        cloud.assert_not_called()

    def test_changed_or_unreadable_role(self, cloud):
        cloud.return_value = json.dumps({'name': META['role'], 'includedPermissions': PERMISSIONS + ['storage.objects.get']})
        with self.assertRaises(SystemExit):
            check({'bindings': [RUNTIME, META]}, 'test', 'api')
        for flag in ({'deleted': True}, {'stage': 'DISABLED'}):
            cloud.return_value = json.dumps(dict(name=META['role'], includedPermissions=PERMISSIONS, **flag))
            with self.assertRaises(SystemExit):
                check({'bindings': [RUNTIME, META]}, 'test', 'api')
        cloud.return_value = b"invalid"
        with self.assertRaisesRegex(SystemExit, "Could not read"):
            check({"bindings": [RUNTIME, META]}, "test", "api")
        cloud.side_effect = subprocess.CalledProcessError(1, 'gcloud')
        with self.assertRaisesRegex(SystemExit, 'iam.roles.get'):
            check({'bindings': [RUNTIME, META]}, 'test', 'api')


if __name__ == '__main__':
    unittest.main()
