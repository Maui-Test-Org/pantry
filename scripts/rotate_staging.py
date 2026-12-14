#!/usr/bin/env python3
import getpass
import json
import os
import subprocess
import sys
import time
import uuid
import warnings
from urllib.request import urlopen

PROJECT = 'maui-test-517710'
SECRET = 'pantry-staging-db-password'
WEB = 'https://pantry-web-6onowxiqma-et.a.run.app'
RUN = ['run', 'services', 'update', 'pantry-api', '--region=asia-southeast2']


def cloud(*args, data=None):
    # Expanded flags and API errors must not end up in CLI logs or the terminal.
    subprocess.run(['gcloud', *args, '--project=' + PROJECT, '--quiet'],
                   input=data, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                   env=dict(os.environ, CLOUDSDK_CORE_DISABLE_FILE_LOGGING='true',
                            CLOUDSDK_CORE_LOG_HTTP='false'))


def rotate(password):
    print('Updating Cloud SQL...')
    cloud('sql', 'users', 'set-password', 'pantry', '--instance=pantry-staging',
          '--flags-file=/dev/stdin', data=json.dumps({'--password': password}).encode())
    print('Publishing the new secret version...')
    cloud('secrets', 'versions', 'add', SECRET, '--data-file=-', data=password.encode())
    print('Restarting the API...')
    cloud(*RUN, '--update-secrets=PGPASSWORD=' + SECRET + ':latest',
          '--update-env-vars=ROTATION_ID=' + uuid.uuid4().hex)
    for _ in range(12):
        try:
            with urlopen(WEB + '/api/health', timeout=5) as response:
                status = json.load(response)
            if status == {'api': 'up', 'database': 'up'}:
                print('API and database up:', WEB + '/status')
                return
        except (OSError, ValueError):
            pass
        time.sleep(5)
    raise SystemExit('Rotation applied but health not confirmed. Check ' + WEB + '/status')


def main():
    warnings.simplefilter('error', getpass.GetPassWarning)
    try:
        password = getpass.getpass('New staging database password: ')
        if not password or '\x00' in password or password != getpass.getpass('Confirm password: '):
            raise SystemExit('Invalid or mismatched input. Nothing changed.')
    except (getpass.GetPassWarning, EOFError, KeyboardInterrupt):
        raise SystemExit('Use an interactive Cloud Shell terminal. Nothing changed.')
    try:
        rotate(password)
    except (OSError, subprocess.CalledProcessError, KeyboardInterrupt):
        raise SystemExit('Rotation interrupted. Staging may be unavailable. See README recovery steps.')


if __name__ == '__main__':
    main()
