const $ = id => document.getElementById(id);
const won = n => Math.round(n || 0).toLocaleString("ko-KR");
const num = v => Number(String(v ?? "").replace(/[^\d.]/g, "")) || 0;
// 에듀파인 주소: 전국 17개 시도 모두 "klef.○○○.go.kr" 꼴이다 (예: 세종 klef.sje.go.kr, 경기 klef.goe.go.kr).
// 목록에 없는 주소라도 klef. 으로 시작하는 https 주소면 에듀파인으로 본다.
const isEdufineUrl = u => { try { const x = new URL(u); return x.protocol === "https:" && /^klef\.[a-z]+\.(go\.)?kr$/.test(x.hostname); } catch (e) { return false; } };
const HEAD = ["내용", "규격", "수량", "단위", "예상단가", "예상금액"];
const LETTERS = "가나다라마바사아자차카타파하";
// 기안 내용 칸
const FIELDS = ["fmt", "year", "project", "label", "refs", "vendor", "budget"];
// 학년도: 3월 1일에 바뀐다 (1·2월은 앞 학년도)
const schoolYear = (d = new Date()) => d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear();

/* ---------- 기안 양식 (v0.7.0: 직접 고치기·여러 개·파일로 주고받기) ----------
   바꿔 넣는 말: {학년도} {사업내용} {품목} {금액} {금액한글} {시장조사처} {관련} {예산} {오늘} {번호} {가} {끝}
   - {번호}는 1, 2, 3…  {가}는 가, 나, 다… ({번호} 줄이 나오면 다시 '가'부터)
   - 관련·시장조사처·예산처럼 비어 있는 말이 든 줄은 통째로 빠진다
   - 관련이 여러 줄이면 "1. 관련" 아래에 "가. …" 줄로 나눠 적는다
   - {끝}만 있는 줄은 바로 윗줄 끝에 "  끝."을 붙인다 */
const DEFAULT_TEMPLATES = [
  { id: "simple", name: "기본 양식 (관련·붙임)", title: "{학년도}학년도 {사업내용} 물품 구입",
    body: "{번호}. 관련: {관련}\n{번호}. {학년도}학년도 {사업내용}에 필요한 물품을 다음과 같이 구입하고자 합니다.\n  {가}. 품목: {품목}.\n  {가}. 금액: 금{금액}원(금{금액한글}원)\n  {가}. 시장조사처: {시장조사처}.\n\n붙임  지출품의서 1부.  끝." },
  { id: "short", name: "아주 간단", title: "{학년도}학년도 {사업내용} 물품 구입",
    body: "{학년도}학년도 {사업내용}에 필요한 물품을 다음과 같이 구입하고자 합니다.\n {번호}. 품목: {품목}\n {번호}. 금액: {금액}원\n {번호}. 시장조사처: {시장조사처}.\n{끝}" }
];
let templates = DEFAULT_TEMPLATES.map(t => ({ ...t }));
const tpl = () => templates.find(t => t.id === form.fmt) || templates[0];

/* ---------- 저장 (이 컴퓨터 크롬에만) ---------- */
let items = [];
let form = { fmt: "simple", year: schoolYear(), yearAt: schoolYear(), project: "", label: "", refs: "", vendor: "", budget: "", budgetAuto: false, mode: "replace" };
async function load() {
  const got = await chrome.storage.local.get(["items", "form", "templates"]);
  items = Array.isArray(got.items) ? got.items : [];
  if (got.form) form = { ...form, ...got.form };
  if (Array.isArray(got.templates) && got.templates.length) templates = got.templates;
  // 학년도가 바뀌었으면(3월 1일) 새 학년도로. 같은 학년도 안에서 직접 고친 값은 그대로 둔다
  if (form.yearAt !== schoolYear()) { form.year = schoolYear(); form.yearAt = schoolYear(); }
  if (!templates.some(t => t.id === form.fmt)) form.fmt = templates[0].id;
  document.querySelector(`input[name="mode"][value="${form.mode}"]`)?.click();
  drawTemplates(); showForm();
  drawRows(); render();
}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => chrome.storage.local.set({ items, form, templates }), 300);
}
const showForm = () => FIELDS.forEach(k => $(k).value = form[k] ?? "");
FIELDS.forEach(k => $(k).addEventListener("input", () => {
  form[k] = $(k).value;
  if (k === "year") form.yearAt = schoolYear();
  if (k === "budget") form.budgetAuto = false; // 직접 적은 예산 이름은 에듀파인에서 다시 읽지 않는다
  if (k === "fmt") showTplEditor();
  render(); save();
}));
document.querySelectorAll('input[name="mode"]').forEach(r => r.addEventListener("change", () => { if (r.checked) { form.mode = r.value; save(); } }));
function say(id, msg, kind) { const el = $(id); el.textContent = msg; el.className = "state" + (kind ? " " + kind : ""); }

/* ---------- 품목 표 ---------- */
// 예상금액: 예상단가가 있으면 수량 × 예상단가, 비어 있으면 읽어 온(또는 직접 적은) 금액
const blank = v => v === "" || v === null || v === undefined;
const amt = o => blank(o.price) ? num(o.amount) : num(o.qty) * num(o.price);
const newRow = () => ({ name: "", spec: "", qty: 1, unit: "개", price: "", amount: 0 });
function drawRows() {
  const tb = $("rows");
  tb.innerHTML = "";
  if (!items.length) items.push(newRow());
  items.forEach((it, i) => {
    const tr = document.createElement("tr");
    if (it.done) tr.className = "done";
    tr.innerHTML = `
      <td class="pick"><input type="checkbox" class="sel" title="이번에 넣을 품목으로 고르기"${it.sel ? " checked" : ""}>${it.done ? `<button class="badge" title="${it.budget ? "예산: " + it.budget.replace(/"/g, "&quot;") + " · " : ""}누르면 '넣음' 표시를 지워요">✓${it.done}차</button>` : ""}</td>
      <td><input data-k="name" style="min-width:56px"></td><td><input data-k="spec" style="width:40px"></td>
      <td><input data-k="qty" class="n" inputmode="numeric" style="width:30px"></td>
      <td><input data-k="unit" style="width:32px"></td>
      <td><input data-k="price" class="n" inputmode="numeric" style="width:54px" placeholder="공란"></td>
      <td><input data-k="amount" class="n" inputmode="numeric" style="width:60px" title="예상금액 (예상단가가 있으면 수량 × 예상단가)"></td>
      <td><button class="x" title="이 품목 삭제">✕</button></td>`;
    tr.querySelector(".sel").onchange = e => { it.sel = e.target.checked; render(); save(); };
    const badge = tr.querySelector(".badge");
    if (badge) badge.onclick = () => { it.done = 0; delete it.budget; delete it.day; delete it.title; drawRows(); render(); save(); };
    const box = k => tr.querySelector(`input[data-k="${k}"]`);
    const show = () => {
      box("price").value = blank(it.price) ? "" : won(it.price);
      box("amount").value = won(amt(it));
    };
    tr.querySelectorAll("input[data-k]").forEach(inp => {
      const k = inp.dataset.k;
      if (k !== "price" && k !== "amount") inp.value = it[k] ?? "";
      if (k === "name") { inp.title = inp.value; inp.addEventListener("input", () => inp.title = inp.value); } // 긴 품명은 마우스를 올리면 전체가 보임
      inp.addEventListener("input", () => {
        const v = inp.value;
        if (k === "qty") { it.qty = num(v); if (!blank(it.price)) box("amount").value = won(amt(it)); else if (it.qty && num(it.amount) % it.qty === 0) { it.price = num(it.amount) / it.qty; box("price").value = won(it.price); } }
        else if (k === "price") { it.price = v.trim() === "" ? "" : num(v); if (!blank(it.price)) it.amount = amt(it); box("amount").value = won(amt(it)); }
        else if (k === "amount") {
          // 예상금액을 고치면 예상단가 = 예상금액 ÷ 수량 (나누어떨어지지 않으면 공란)
          it.amount = num(v);
          const q = num(it.qty);
          it.price = q && it.amount % q === 0 ? it.amount / q : "";
          box("price").value = blank(it.price) ? "" : won(it.price);
        }
        else it[k] = v;
        render(); save();
      });
      if (k === "price" || k === "amount") inp.addEventListener("blur", show);
    });
    show();
    tr.querySelector(".x").onclick = () => { items.splice(i, 1); drawRows(); render(); save(); };
    tb.appendChild(tr);
  });
}
const goodItems = () => items.filter(o => (o.name || "").trim());
// 이번에 넣을 품목: 체크한 품목. 하나도 체크하지 않았으면 아직 안 넣은 품목 전부. (v0.7.0 예산별로 나눠 넣기)
const picked = () => { const g = goodItems(); const s = g.filter(o => o.sel); return s.length ? s : g.filter(o => !o.done); };
const sumOf = list => list.reduce((a, o) => a + amt(o), 0);

/* ---------- 기안 제목·본문 ---------- */
function toKorean(n) {
  n = Math.floor(Math.abs(n));
  if (!n) return "영";
  const d = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"], s = ["", "십", "백", "천"], b = ["", "만", "억", "조"];
  let out = "", gi = 0;
  while (n > 0) {
    const g = n % 10000; n = Math.floor(n / 10000);
    if (g) {
      let part = "", x = g;
      for (let i = 0; i < 4; i++) { const k = x % 10; x = Math.floor(x / 10); if (k) part = d[k] + s[i] + part; }
      out = part + b[gi] + out;
    }
    gi++;
  }
  return out;
}
const dotDate = (d = new Date()) => `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
// 양식 글자에 값을 채운다 (위 설명의 규칙대로)
function fillTemplate(text, v) {
  const out = [];
  let no = 0, sub = 0;
  for (let line of String(text || "").replace(/\r\n?/g, "\n").split("\n")) {
    // "{학년도}학년도 "는 학년도가 비어 있으면 통째로 뺀다
    line = line.replace(/\{학년도\}학년도\s?/g, v.학년도 ? `${v.학년도}학년도 ` : "");
    if (line.trim() === "{끝}") { if (out.length) out[out.length - 1] += "  끝."; continue; }
    const keys = [...line.matchAll(/\{([^{}\s]+)\}/g)].map(m => m[1]).filter(k => k in v);
    if (keys.some(k => k !== "번호" && k !== "가" && String(v[k] ?? "") === "")) continue; // 빈 값이 든 줄은 뺀다
    // 관련이 여러 줄이면 머리 줄 + "가. …" 줄들
    if (keys.includes("관련") && v.관련목록.length > 1) {
      if (line.includes("{번호}")) { no++; sub = 0; }
      const headPart = line.slice(0, line.indexOf("{관련}")).replace(/[\s:：]+$/, "");
      out.push(headPart.replace(/\{번호\}/g, no).replace(/\{([^{}\s]+)\}/g, (m, k) => k in v && k !== "가" ? v[k] : m));
      const indent = (line.match(/^\s*/)[0]) + "  ";
      v.관련목록.forEach((r, i) => out.push(`${indent}${LETTERS[i] || i + 1}. ${r}`));
      continue;
    }
    if (line.includes("{번호}")) { no++; sub = 0; line = line.replace(/\{번호\}/g, no); }
    if (line.includes("{가}")) { line = line.replace(/\{가\}/g, () => LETTERS[sub++] || sub); }
    out.push(line.replace(/\{([^{}\s]+)\}/g, (m, k) => k in v ? String(v[k]) : m));
  }
  return out.join("\n");
}
function build(list = picked()) {
  const sum = sumOf(list);
  const goods = list.filter(o => o.name.trim() !== "배송비");
  const first = form.label || goods[0]?.name || "○○";
  const refs = (form.refs || "").split("\n").map(s => s.trim()).filter(Boolean);
  const v = {
    학년도: String(form.year || "").trim(), 사업내용: form.project || "○○",
    품목: `${first}${goods.length > 1 ? ` 외 ${goods.length - 1}종` : ""}`,
    금액: won(sum), 금액한글: toKorean(sum),
    시장조사처: (form.vendor || "").split(",").map(s => s.trim()).filter(Boolean).join(", "),
    관련: refs.length === 1 ? refs[0] : refs.length ? refs.join(", ") : "", 관련목록: refs,
    예산: (form.budget || "").trim(), 오늘: dotDate(), 번호: "", 가: ""
  };
  const t = tpl();
  return { title: fillTemplate(t.title, v).split("\n")[0], body: fillTemplate(t.body, v), sum };
}

function render() {
  const g = goodItems(), list = picked(), d = build(list);
  $("sum").textContent = won(d.sum);
  $("sumAll").textContent = won(sumOf(g));
  const sel = g.filter(o => o.sel).length, left = g.filter(o => !o.done).length;
  $("pickInfo").textContent = sel ? `체크한 ${sel}개` : (g.length && !left ? "모두 넣었어요" : `안 넣은 ${left}개 모두`);
  $("allInfo").textContent = `${g.length}개 품목`;
  $("pvTitle").textContent = d.title;
  $("pvBody").textContent = d.body;
}
$("pickLeft").onclick = () => { goodItems().forEach(o => o.sel = !o.done); drawRows(); render(); save(); };
$("pickNone").onclick = () => { items.forEach(o => o.sel = false); drawRows(); render(); save(); };
$("addRow").onclick = () => { items.push(newRow()); drawRows(); save(); };
$("clearAll").onclick = () => {
  items = [];
  form = { ...form, project: "", label: "", vendor: "", budget: "", budgetAuto: false }; // 양식·학년도·관련은 그대로 둔다
  showForm(); drawRows(); render(); save(); say("readState", ""); say("fillState", "");
};

/* ---------- 양식 고치기 (v0.7.0) ---------- */
function drawTemplates() {
  $("fmt").innerHTML = templates.map(t => `<option value="${t.id}">${t.name.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</option>`).join("");
  $("fmt").value = tpl().id;
}
function showTplEditor() {
  const t = tpl();
  $("tplName").value = t.name; $("tplTitle").value = t.title; $("tplBody").value = t.body;
  const def = DEFAULT_TEMPLATES.find(d => d.id === t.id);
  $("tplReset").hidden = !def;
  $("tplDel").textContent = "이 양식 지우기"; delete $("tplDel").dataset.sure;
}
$("tplEdit").onclick = () => { const box = $("tplBox"); box.hidden = !box.hidden; if (!box.hidden) showTplEditor(); };
$("tplClose").onclick = () => { $("tplBox").hidden = true; };
[["tplName", "name"], ["tplTitle", "title"], ["tplBody", "body"]].forEach(([id, k]) => $(id).addEventListener("input", () => {
  tpl()[k] = $(id).value;
  if (k === "name") drawTemplates();
  render(); save();
}));
const newId = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
$("tplCopy").onclick = () => {
  const t = tpl();
  const c = { id: newId(), name: `${t.name} (복사본)`, title: t.title, body: t.body };
  templates.push(c); form.fmt = c.id;
  drawTemplates(); showTplEditor(); render(); save();
  $("tplName").select();
  say("tplState", "새 양식을 만들었어요. 이름과 내용을 우리 학교에 맞게 고쳐 주세요.", "ok");
};
$("tplDel").onclick = () => {
  const b = $("tplDel");
  if (templates.length < 2) { say("tplState", "양식은 하나 이상 있어야 해요.", "err"); return; }
  if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "한 번 더 누르면 지워요"; return; }
  templates = templates.filter(t => t.id !== form.fmt); form.fmt = templates[0].id;
  drawTemplates(); showTplEditor(); render(); save();
  say("tplState", "양식을 지웠어요.", "ok");
};
$("tplReset").onclick = () => {
  const def = DEFAULT_TEMPLATES.find(d => d.id === form.fmt);
  if (!def) return;
  Object.assign(tpl(), { name: def.name, title: def.title, body: def.body });
  drawTemplates(); showTplEditor(); render(); save();
  say("tplState", "처음 양식으로 되돌렸어요.", "ok");
};
// 양식 파일: 학교를 옮기거나 다른 선생님과 나눌 때
$("tplExport").onclick = () => {
  const data = { app: "품의작성 도우미", kind: "기안 양식", v: 1, made: today(), templates: templates.map(({ name, title, body }) => ({ name, title, body })) };
  download(`품의양식_${today()}.json`, new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
  say("tplState", `양식 ${templates.length}개를 파일로 저장했어요. 다른 컴퓨터나 새 학교에서 [양식 파일 불러오기]로 넣을 수 있어요.`, "ok");
};
$("tplImport").onclick = () => $("tplFile").click();
$("tplFile").onchange = async e => {
  const file = e.target.files[0]; e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const list = (Array.isArray(data) ? data : data.templates || []).filter(t => t && typeof t.body === "string")
      .map(t => ({ name: String(t.name || "불러온 양식").slice(0, 40), title: String(t.title || ""), body: String(t.body) }));
    if (!list.length) throw new Error("양식이 없어요");
    let added = 0, replaced = 0, firstNew = "", firstSame = "";
    for (const t of list) {
      const same = templates.find(x => x.name === t.name);
      if (same) { Object.assign(same, t); replaced++; firstSame ||= same.id; }
      else { const id = newId(); templates.push({ id, ...t }); added++; firstNew ||= id; }
    }
    form.fmt = firstNew || firstSame; // 새로 들어온 양식을 먼저 고른다
    drawTemplates(); showTplEditor(); render(); save();
    say("tplState", `양식을 불러왔어요 (새로 ${added}개${replaced ? `, 같은 이름 ${replaced}개는 새 내용으로 바꿈` : ""}).`, "ok");
  } catch (err) {
    say("tplState", "양식 파일을 읽지 못했어요. [양식 파일로 내보내기]로 만든 .json 파일인지 확인해 주세요.", "err");
  }
};

/* ---------- 지금 탭 ---------- */
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/* ---------- ① 장바구니 읽기 (AI 없이, 무료) ---------- */
// 시장조사처에 넣을 쇼핑몰 이름
const SHOPS = [
  [/coupang/, "쿠팡"], [/officedepot/, "오피스디포"], [/11st/, "11번가"], [/gmarket/, "G마켓"], [/auction/, "옥션"],
  [/ssg\.com/, "SSG닷컴"], [/smartstore|shopping\.naver|naver/, "네이버쇼핑"], [/kyobobook/, "교보문고"], [/yes24/, "예스24"],
  [/aladin/, "알라딘"], [/s2b/, "S2B"], [/alpha/, "알파문구"], [/lotteon/, "롯데온"], [/interpark/, "인터파크"], [/wemakeprice/, "위메프"], [/tmon/, "티몬"], [/i-?scream|iscream/, "아이스크림몰"]
];
const shopName = host => (SHOPS.find(([re]) => re.test(host)) || [, ""])[1];
// 장바구니 화면처럼 보이는 탭인지: 주소나 제목에 cart·basket·장바구니가 있음
const isCartTab = t => !!t && /^https?:/.test(t.url || "") && !isEdufineUrl(t.url) &&
  /cart|basket|장바구니/i.test((t.url || "") + " " + (t.title || ""));
// 앞에 있는 탭이 장바구니가 아니면(예: 에듀파인), 모든 창에서 장바구니 탭을 찾아 가장 최근에 본 것을 쓴다
async function cartTab() {
  const front = await activeTab();
  if (isCartTab(front)) return front;
  const carts = (await chrome.tabs.query({})).filter(isCartTab)
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return carts[0] || front;
}

$("readCart").onclick = async () => {
  const tab = await cartTab();
  if (!tab || !/^https?:/.test(tab.url || "")) { say("readState", "쇼핑몰 장바구니 화면을 연 탭에서 눌러 주세요.", "err"); return; }
  const host = new URL(tab.url).hostname;
  let rules;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["rules.js"] });
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => pumuiReadCart() });
    rules = r.result || { items: [] };
  } catch (e) {
    say("readState", `이 페이지는 읽을 수 없어요. 쇼핑몰 장바구니 화면에서 눌러 주세요. (읽은 화면: ${tab.title || host} / 원인: ${e && e.message || e})`, "err"); return;
  }
  const read = (rules.items || []).map(o => {
    const qty = num(o.qty) || 1, price = blank(o.price) ? "" : num(o.price);
    return { name: String(o.name || "").trim(), spec: String(o.spec || "").trim(), qty,
      unit: String(o.unit || "개").trim(), price, amount: num(o.amount) || (blank(price) ? 0 : qty * price) };
  }).filter(o => o.name && o.amount);
  if (!read.length) {
    // 어느 화면을 읽었는지, 어디서 막혔는지 함께 보여 준다 (쇼핑몰 화면이 바뀌었는지 판단용)
    const d = rules.diag || {};
    say("readState", `품목을 읽지 못했어요. 장바구니 화면이 맞는지, 상품이 체크되어 있는지 확인해 주세요.\n` +
      `[읽은 화면: ${tab.title || host}]\n[체크칸 ${d.boxes ?? "?"}개 · 상품 묶음 ${d.blocks ?? "?"}개 · 체크된 상품 ${d.checked ?? "?"}개]`, "err");
    return;
  }
  // 배송비는 업체(상품)마다 따로 그 품목 바로 아래 줄에 들어 있다 (rules.js)
  // 읽는 방식 (v0.7.0): 새로 채우기 / 뒤에 덧붙이기 / 새 품목만 덧붙이기
  const mode = form.mode || "replace";
  const key = o => (o.name + "|" + (o.spec || "")).replace(/\s+/g, "").toLowerCase();
  const have = new Set(goodItems().filter(o => o.name !== "배송비").map(key));
  // 새 품목만: 표에 이미 있는 품목(이름·규격이 같은 것)은 빼고, 빠진 품목에 딸린 배송비 줄도 뺀다
  let add = read;
  if (mode === "new") {
    add = [];
    let keep = true;
    for (const o of read) {
      if (o.name === "배송비") { if (keep) add.push(o); continue; }
      keep = !have.has(key(o));
      if (keep) add.push(o);
    }
  }
  const skipped = read.filter(o => o.name !== "배송비").length - add.filter(o => o.name !== "배송비").length;
  items = mode === "replace" ? add : goodItems().concat(add);
  const shop = shopName(host);
  if (shop) {
    const list = mode === "replace" ? [] : (form.vendor || "").split(",").map(s => s.trim()).filter(Boolean);
    if (!list.includes(shop)) list.push(shop);
    form.vendor = list.join(", "); showForm();
  }
  drawRows(); render(); save();
  const n = add.filter(o => o.name !== "배송비").length;
  const how = mode === "replace" ? "" : " 표 아래에 더했어요.";
  say("readState", `품목 ${n}개를 읽었어요 (합계 ${won(sumOf(add))}원).${how}${skipped ? ` 이미 표에 있던 ${skipped}개는 뺐어요.` : ""}\n[읽은 화면: ${tab.title || host}]`, "ok");
};

/* ---------- ④ 에듀파인에 넣기 ---------- */
// 지금 탭과 다른 창(팝업)에 열린 에듀파인 탭에서 가장 최근에 클릭한 칸을 찾는다
async function focusedFrame() {
  // 에듀파인 탭에서만 찾는다 (전국 시도: klef.○○○.go.kr)
  const tabs = (await chrome.tabs.query({}).catch(() => [])).filter(t => isEdufineUrl(t.url || ""));
  let best = null;
  for (const tab of tabs) {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content.js"] }).catch(() => {});
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => (window.__pumuiLastFocus ? window.__pumuiLastFocus() : 0)
    }).catch(() => []);
    for (const r of res) if (r.result > 0 && (!best || r.result > best.t)) best = { tab, frameId: r.frameId, t: r.result };
  }
  return best;
}

// 에듀파인 페이지 안쪽(넥사크로)에서 nexa.js 함수를 부른다
async function nexa(f, fn, args) {
  const target = { tabId: f.tab.id, frameIds: [f.frameId] };
  await chrome.scripting.executeScript({ target, world: "MAIN", files: ["nexa.js"] });
  const [x] = await chrome.scripting.executeScript({ target, world: "MAIN", func: (fn, args) => window.__pumuiNexa[fn](...args), args: [fn, args] });
  return x && x.result;
}
const focusId = async f => { const info = await chrome.tabs.sendMessage(f.tab.id, { type: "focusInfo" }, { frameId: f.frameId }).catch(() => null); return info && info.id || ""; };

/* ---------- 제목·본문 넣기 ---------- */
async function fillText(type, text, label) {
  const f = await focusedFrame();
  if (!f) { say("fillState", `에듀파인 화면에서 ${label} 칸을 먼저 한 번 클릭한 뒤 눌러 주세요.`, "err"); return null; }
  let r;
  try { r = await chrome.tabs.sendMessage(f.tab.id, { type, text }, { frameId: f.frameId }); }
  catch (e) { say("fillState", "에듀파인 화면과 연결하지 못했어요. 에듀파인 탭을 새로고침(F5)하고 다시 해 주세요.", "err"); return null; }
  // 넥사크로 칸이면 화면 글자가 데이터 값에도 들어갔는지 맞춰 준다
  if (r && r.ok) {
    try {
      const id = await focusId(f);
      if (/^mainframe\./.test(id)) await nexa(f, "setText", [id.replace(/:(input|textarea)$/, "").replace(/\.(comboedit|calendaredit)$/, ""), text]);
    } catch (e) {}
  }
  return !!(r && r.ok);
}
$("fillTitle").onclick = async () => {
  const ok = await fillText("fillText", build().title, "제목");
  if (ok) say("fillState", "제목을 넣었어요.", "ok");
  else if (ok === false) say("fillState", "제목을 넣지 못했어요. 제목 칸을 다시 클릭하고 눌러 주세요.", "err");
};
$("fillBody").onclick = async () => {
  const ok = await fillText("fillBody", build().body, "본문");
  if (ok) say("fillState", "본문을 넣었어요. 줄 바꿈과 띄어쓰기가 맞는지 확인해 주세요.", "ok");
  else if (ok === false) say("fillState", "본문을 넣지 못했어요. 본문 칸 안을 클릭하고 다시 눌러 주세요.", "err");
};

/* ---------- 에듀파인에서 고른 예산 이름 읽기 ---------- */
async function readBudgetName(f) {
  const id = await focusId(f);
  if (!/^mainframe\./.test(id)) return "";
  const path = id.includes(".body.") ? id.split(".body.")[0] : id.replace(/:(input|textarea)$/, "");
  return (await nexa(f, "budgetName", [path]).catch(() => "")) || "";
}
function setBudget(name, auto) { form.budget = name; form.budgetAuto = !!auto; $("budget").value = name; render(); save(); }
$("readBudget").onclick = async () => {
  const f = await focusedFrame();
  if (!f) { say("fillState", "에듀파인 품의 화면에서 품목내역 칸을 한 번 클릭한 뒤 눌러 주세요.", "err"); return; }
  const name = await readBudgetName(f).catch(() => "");
  if (name) { setBudget(name, true); say("fillState", `예산 이름을 읽었어요: ${name}`, "ok"); }
  else say("fillState", "예산 이름을 찾지 못했어요. 에듀파인 위쪽 예산내역에서 예산을 고른 뒤, 품목내역 칸을 클릭하고 다시 눌러 주세요.", "err");
};

$("fillGrid").onclick = async () => {
  const list = picked();
  // 예상단가가 공란이면 비워 두고 예상금액만 넣는다
  const rows = list.map(o => [o.name, o.spec, String(num(o.qty)), o.unit, blank(o.price) ? "" : String(num(o.price)), String(amt(o))]);
  if (!rows.length) { say("fillState", goodItems().length ? "모두 넣었어요. 다시 넣으려면 넣을 품목을 체크해 주세요." : "넣을 품목이 없어요.", "err"); return; }
  $("fillGrid").disabled = true;
  try {
    const f = await focusedFrame();
    if (!f) { say("fillState", "에듀파인 품목내역 첫 줄 '내용' 칸을 먼저 한 번 클릭한 뒤 눌러 주세요.", "err"); return; }
    let r = null;
    // 에듀파인(넥사크로) 표: 표에 연결된 데이터에 직접 넣는다
    try {
      const id = await focusId(f);
      if (/^mainframe\./.test(id) && id.includes(".body.")) {
        const rep = await nexa(f, "fill", [id.split(".body.")[0], rows, HEAD]);
        if (rep && (rep.ok || (rep.failed && rep.failed.length))) r = { ok: !!rep.ok, report: rep };
      }
    } catch (e) {}
    // 안 되면 화면의 칸을 클릭해 넣는 방식
    if (!r) {
      try { r = await chrome.tabs.sendMessage(f.tab.id, { type: "fillGrid", rows }, { frameId: f.frameId }); }
      catch (e) { say("fillState", "에듀파인 화면과 연결하지 못했어요. 에듀파인 탭을 새로고침(F5)하고 다시 해 주세요.", "err"); return; }
    }
    const rep = (r && r.report) || {};
    const idx = Array.isArray(rep.placed) && rep.placed.length ? [...new Set(rep.placed)] : [...Array(rep.done || 0).keys()];
    const placed = idx.length;
    const fails = rep.failed || [];
    if (placed) {
      // 예산 이름이 비었거나 지난번에 에듀파인에서 읽은 것이면, 지금 고른 예산을 다시 읽는다
      if (!(form.budget || "").trim() || form.budgetAuto) { const name = await readBudgetName(f).catch(() => ""); if (name) setBudget(name, true); }
      // 넣은 품목은 'N차'로 표시하고 체크를 푼다 → 다른 예산은 품목을 새로 체크해서 넣는다
      const batch = Math.max(0, ...items.map(o => o.done || 0)) + 1;
      const day = today(), budget = (form.budget || "").trim(), title = build(list).title;
      idx.forEach(i => { const o = list[i]; if (o) Object.assign(o, { done: batch, sel: false, budget, day, title }); });
      drawRows(); render(); save();
    }
    const left = goodItems().filter(o => !o.done).length;
    const next = left ? ` 남은 ${left}개는 다른 예산을 고른 뒤 체크해서 넣으세요.` : "";
    if (placed && !fails.length) say("fillState", `품목 ${placed}줄을 넣고 '✓차수'로 표시했어요. 예상금액과 합계를 확인한 뒤 저장해 주세요.${next}`, "ok");
    else if (placed) say("fillState", `품목 ${placed}줄을 넣었어요. 직접 확인할 곳: ${fails.join(" / ")}`, "err");
    else say("fillState", (fails.length ? fails.join(" / ") + ". " : "") + "품목내역을 넣지 못했어요. [행추가 +]를 한 번 누르고 첫 줄 '내용' 칸을 클릭한 뒤 다시 눌러 주세요.", "err");
  } finally {
    $("fillGrid").disabled = false;
  }
};

/* ---------- 엑셀 ---------- */
function download(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
// 품목내역 엑셀: 에듀파인 품목내역의 [파일 ↑]로 올릴 수 있는 모양 (이번에 넣을 품목, 예상단가가 공란이면 비워 둠)
$("xlsx").onclick = () => {
  const list = picked();
  if (!list.length) { say("fillState", "넣을 품목이 없어요.", "err"); return; }
  const rows = list.map(o => [o.name, o.spec, num(o.qty), o.unit, blank(o.price) ? "" : num(o.price), amt(o)]);
  const ws = XLSX.utils.aoa_to_sheet([HEAD, ...rows]);
  ws["!cols"] = [{ wch: 44 }, { wch: 16 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 12 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "품목내역");
  download(`품목내역_${today()}.xlsx`, new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: XLSX_TYPE }));
  say("fillState", "품목내역 엑셀을 받았어요. 에듀파인 품목내역의 [파일 ↑]로 올릴 수 있어요.", "ok");
};
// 품의 내용 엑셀: 표 전체를 차수·예산과 함께 + 차수별 합계 + 지금 기안문
$("exportList").onclick = () => {
  const g = goodItems();
  if (!g.length) { say("fillState", "표에 품목이 없어요.", "err"); return; }
  const d = build(), day = today(), vendor = form.vendor || "";
  const order = [...g].sort((a, b) => (a.done || 1e9) - (b.done || 1e9));
  const rows = order.map(o => [o.done ? `${o.done}차` : "안 넣음", o.day || "", o.budget || (o.done ? "" : (form.budget || "").trim()), o.title || d.title,
    o.name, o.spec || "", num(o.qty), o.unit, blank(o.price) ? "" : num(o.price), amt(o), vendor]);
  const ws1 = XLSX.utils.aoa_to_sheet([["차수", "넣은 날", "예산", "기안 제목", "내용", "규격", "수량", "단위", "예상단가", "예상금액", "시장조사처"], ...rows,
    ["", "", "", "", "합계", "", "", "", "", sumOf(g), ""]]);
  ws1["!cols"] = [{ wch: 7 }, { wch: 11 }, { wch: 22 }, { wch: 34 }, { wch: 44 }, { wch: 14 }, { wch: 6 }, { wch: 6 }, { wch: 10 }, { wch: 12 }, { wch: 14 }];
  const groups = {};
  g.forEach(o => { const k = o.done || 0; (groups[k] = groups[k] || []).push(o); });
  const sumRows = Object.keys(groups).map(Number).sort((a, b) => (a || 1e9) - (b || 1e9)).map(k => {
    const its = groups[k], goods = its.filter(o => o.name !== "배송비");
    return [k ? `${k}차` : "안 넣음", its[0].day || "", its[0].budget || "", `${goods[0]?.name || its[0].name}${goods.length > 1 ? ` 외 ${goods.length - 1}종` : ""}`, its.length, sumOf(its)];
  });
  const ws2 = XLSX.utils.aoa_to_sheet([["차수", "넣은 날", "예산", "품목", "줄 수", "금액"], ...sumRows]);
  ws2["!cols"] = [{ wch: 7 }, { wch: 11 }, { wch: 22 }, { wch: 40 }, { wch: 6 }, { wch: 12 }];
  const ws3 = XLSX.utils.aoa_to_sheet([["기안 제목"], [d.title], [], ["기안 본문"], ...d.body.split("\n").map(l => [l])]);
  ws3["!cols"] = [{ wch: 80 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, "품의 목록");
  XLSX.utils.book_append_sheet(wb, ws2, "차수별 합계");
  XLSX.utils.book_append_sheet(wb, ws3, "기안문");
  const budget = (form.budget || "").trim();
  const tag = budget ? "_" + budget.split(" / ").pop().replace(/[\\/:*?"<>|]/g, "").slice(0, 20) : "";
  download(`품의_${day}${tag}.xlsx`, new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: XLSX_TYPE }));
  say("fillState", "품의 내용 엑셀을 저장했어요.", "ok");
};

load();
