#!/usr/bin/env python3
import getpass
import json
import os
import subprocess
from http.client import HTTPException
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
    result = subprocess.run(['gcloud', *args, '--project=' + PROJECT, '--quiet'],
                   input=data, check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                   env=dict(os.environ, CLOUDSDK_CORE_DISABLE_FILE_LOGGING='true',
                            CLOUDSDK_CORE_LOG_HTTP='false'))
    return result.stdout


def metadata():
    return json.loads(cloud('secrets', 'describe', SECRET, '--format=json(etag,labels)'))


def check_traffic(expected=None):
    status = json.loads(cloud('run', 'services', 'describe', 'pantry-api',
                              '--region=asia-southeast2', '--format=json(status.traffic,status.latestReadyRevisionName)'))['status']
    ready = status.get('latestReadyRevisionName')
    if not ready or (expected and ready != expected) or not any(
        t.get('latestRevision') and t.get('percent') == 100 and t.get('revisionName') == ready
        for t in status.get('traffic', [])
    ):
        raise SystemExit('Expected the latest ready API revision to serve all traffic. Check Cloud Run.')


def rotate(password):
    check_traffic()
    info = metadata()
    if 'pantry-rotation' in info.get('labels', {}):
        raise SystemExit('Rotation locked. Check with the operator before recovery (README).')
    token = 'r' + uuid.uuid4().hex
    # The ETag makes concurrent attempts to take the same lock mutually exclusive.
    cloud('secrets', 'update', SECRET, '--etag=' + info['etag'], '--update-labels=pantry-rotation=' + token)
    try:
        apply_rotation(password, token)
    except BaseException:
        print('Rotation lock retained. Follow README recovery steps.')
        raise
    info = metadata()
    if info.get('labels', {}).get('pantry-rotation') != token:
        raise SystemExit('Rotation lock changed. Check with other operators.')
    cloud('secrets', 'update', SECRET, '--etag=' + info['etag'], '--remove-labels=pantry-rotation')
    print('API and database up:', WEB + '/status')


def apply_rotation(password, token):
    print('Updating Cloud SQL...')
    cloud('sql', 'users', 'set-password', 'pantry', '--instance=pantry-staging',
          '--flags-file=/dev/stdin', data=json.dumps({'--password': password}).encode())
    print('Publishing the new secret version...')
    cloud('secrets', 'versions', 'add', SECRET, '--data-file=-', data=password.encode())
    print('Restarting the API...')
    cloud(*RUN, '--update-secrets=PGPASSWORD=' + SECRET + ':latest',
          '--revision-suffix=' + token)
    check_traffic('pantry-api-' + token)
    for _ in range(12):
        try:
            with urlopen(WEB + '/api/health', timeout=5) as response:
                status = json.load(response)
            if status == {'api': 'up', 'database': 'up'}:
                return
        except (OSError, ValueError, HTTPException):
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
    except subprocess.CalledProcessError as error:
        step = ' '.join(error.cmd[1:4])
        raise SystemExit(f'{step} failed (exit {error.returncode}). See README recovery steps.')
    except (OSError, ValueError, KeyError, KeyboardInterrupt):
        raise SystemExit('Rotation interrupted. Staging may be unavailable. See README recovery steps.')


if __name__ == '__main__':
    main()
