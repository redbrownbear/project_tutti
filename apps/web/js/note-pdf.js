// 산 악보 PDF 내려받기(웹 v16). 서버가 쪽 이미지를 묶은 PDF의 내려받기 주소를 주고(산 사람 · 올린 선생님만),
// 브라우저는 그 주소를 열어 파일로 저장한다. 주소는 잠깐만 살아 있어 누를 때마다 새로 받는다.
import { api } from "./api.js";
import { t } from "./shared/i18n.js";
import { busy, toast } from "./shared/ui.js";

export async function downloadNotePdf(id) {
  const { url, pageCount } = await api.notePdf(id);
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  toast(t("mk.dl_started", { n: pageCount }));
}

/** 화면 안의 [data-pdf="<악보 id>"] 버튼을 내려받기에 잇는다. 받은 뒤 after()를 부른다(목록의 '내려받음' 표시 갱신) */
export function bindNotePdf(root, after) {
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pdf]");
    if (!b || !root.contains(b)) return;
    e.preventDefault();
    busy(b, async () => {
      await downloadNotePdf(b.dataset.pdf);
      after?.(b.dataset.pdf);
    });
  });
}
