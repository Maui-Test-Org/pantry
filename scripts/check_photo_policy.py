import json
import subprocess
import sys


def check(policy, project, runtime):
    expected = {'role': 'roles/storage.objectUser', 'members': ['serviceAccount:' + runtime]}
    bindings = list(policy.get('bindings', []))
    if expected not in bindings:
        sys.exit('Grant the API runtime Storage Object User on the photo bucket. See README.md.')
    bindings.remove(expected)
    if not bindings:
        return

    role = f'projects/{project}/roles/pantryBucketMeta'
    if (len(bindings) != 1 or set(bindings[0]) != {'role', 'members'} or
            bindings[0]['role'] != role or not bindings[0]['members'] or
            not all(m.startswith(('principal://iam.googleapis.com/', 'serviceAccount:'))
                    for m in bindings[0]['members'])):
        sys.exit('Unexpected photo bucket grant. See README.md.')
    try:
        definition = json.loads(subprocess.check_output([
            'gcloud', 'iam', 'roles', 'describe', 'pantryBucketMeta', '--project', project, '--format=json'
        ]))
    except (subprocess.CalledProcessError, ValueError):
        sys.exit('Could not read pantryBucketMeta. Check the error above, sign-in and iam.roles.get. See README.md.')
    if definition.get('deleted') or definition.get('stage') == 'DISABLED':
        sys.exit('The pantryBucketMeta role is not active. See README.md.')
    if (definition.get('name') != role or set(definition.get('includedPermissions', [])) !=
            {'storage.buckets.get', 'storage.buckets.getIamPolicy'}):
        sys.exit('The pantryBucketMeta role must read bucket settings only. See README.md.')


if __name__ == '__main__':
    check(json.load(sys.stdin), sys.argv[1], sys.argv[2])
