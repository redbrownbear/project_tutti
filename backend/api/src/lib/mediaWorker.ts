import { applicationDefault } from 'firebase-admin/app';

/**
 * 얼굴 모자이크 처리기(Cloud Run Job)를 바로 실행한다. jobName = projects/P/locations/L/jobs/J.
 * 이미 돌고 있으면 새 실행도 대기 작업만 가져가므로(skip locked) 겹쳐도 괜찮다.
 */
export function createMediaWorkerKick(jobName: string) {
  const credential = applicationDefault();
  return {
    async kick() {
      const { access_token } = await credential.getAccessToken();
      const res = await fetch(`https://run.googleapis.com/v2/${jobName}:run`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${access_token}`, 'content-type': 'application/json' },
        body: '{}',
      });
      if (!res.ok) throw new Error(`run job ${res.status}: ${(await res.text()).slice(0, 300)}`);
    },
  };
}
