// 악기 묶음(건반 · 현악 · 목관…). 웹 악기 고르기와 같은 묶음이다 — 웹 js/onboarding.js의 FAMILIES를 바꾸면 같이 고친다.
const FAMILIES = {
  classical: [
    ["건반", ["piano", "organ"]],
    ["현악", ["violin", "viola", "cello", "contrabass", "harp", "cl-guitar"]],
    ["목관", ["flute", "oboe", "clarinet", "bassoon", "saxophone", "recorder", "harmonica"]],
    ["금관", ["horn", "trumpet", "trombone", "tuba"]],
    ["타악", ["percussion", "marimba"]],
    ["성악 · 이론", ["voice", "composition-cl", "conducting", "theory"]],
  ],
  popular: [
    ["보컬", ["pop-vocal", "rap", "musical-vocal", "songwriter"]],
    ["건반", ["pop-keys", "jazz-piano"]],
    ["기타", ["el-guitar", "ac-guitar", "bass"]],
    ["타악", ["drums", "pop-percussion"]],
    ["관악", ["jazz-sax", "pop-trumpet", "pop-harmonica"]],
    ["작 · 편곡", ["pop-compose", "arrange", "midi"]],
  ],
  gugak: [
    ["현악", ["gayageum", "geomungo", "haegeum", "ajaeng"]],
    ["관악", ["daegeum", "piri", "danso"]],
    ["타악", ["janggu", "buk"]],
    ["성악", ["pansori", "minyo", "jeongga"]],
    ["작곡", ["gugak-compose"]],
  ],
};
const short = (c) => c.slug.replace(/^music-/, "");

/** 한 장르의 악기를 묶는다 → [[묶음 이름, 분야[]]…]. 묶음 안 순서는 들어온 순서 그대로 */
export function instGroups(list, genre) {
  const out = (FAMILIES[genre] ?? []).map(([name, slugs]) => [name, list.filter((c) => slugs.includes(short(c)))]);
  const used = new Set(out.flatMap(([, l]) => l));
  out.push([FAMILIES[genre] ? "그 밖에" : "분야", list.filter((c) => !used.has(c))]);
  return out.filter(([, l]) => l.length);
}
