// 모든 테스트 파일 앞에서 한 번: 바깥 사이트를 부르지 않게 한다. 필요한 테스트는 가짜를 끼워 쓴다.
import { setImslpFetcher } from '../src/lib/imslp.js';
import { setYoutubeLengthFetcher } from '../src/lib/youtube.js';

setImslpFetcher(null);
setYoutubeLengthFetcher(null);
