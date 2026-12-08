const $ = id => document.getElementById(id);
const won = n => Math.round(n || 0).toLocaleString("ko-KR");
const num = v => Number(String(v ?? "").replace(/[^\d.]/g, "")) || 0;
// 에듀파인 주소: 전국 17개 시도 모두 "klef.○○○.go.kr" 꼴이다 (예: 세종 klef.sje.go.kr, 경기 klef.goe.go.kr).
// 목록에 없는 주소라도 klef. 으로 시작하는 https 주소면 에듀파인으로 본다.
const isEdufineUrl = u => { try { const x = new URL(u); return x.protocol === "https:" && /^klef\.[a-z]+\.(go\.)?kr$/.test(x.hostname); } catch (e) { return false; } };
const HEAD = ["내용", "규격", "수량", "단위", "예상단가", "예상금액"];
const LETTERS = "가나다라마바사아자차카타파하";
// 기안 내용 칸 (v0.6.0에서 다시 넣음)
const FIELDS = ["fmt", "year", "project", "label", "refs", "vendor", "budget"];

/* ---------- 저장 (이 컴퓨터 크롬에만) ---------- */
let items = [];
let form = { fmt: "simple", year: new Date().getFullYear(), project: "", label: "", refs: "", vendor: "", budget: "" };
async function load() {
  const got = await chrome.storage.local.get(["items", "form"]);
  items = Array.isArray(got.items) ? got.items : [];
  if (got.form) form = { ...form, ...got.form };
  showForm();
  drawRows(); render();
}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => chrome.storage.local.set({ items, form }), 300);
}
const showForm = () => FIELDS.forEach(k => $(k).value = form[k] ?? "");
FIELDS.forEach(k => $(k).addEventListener("input", () => { form[k] = $(k).value; render(); save(); }));
function say(id, msg, kind) { const el = $(id); el.textContent = msg; el.className = "state" + (kind ? " " + kind : ""); }

/* ---------- 품목 표 ---------- */
// 예상금액: 예상단가가 있으면 수량 × 예상단가, 비어 있으면 읽어 온(또는 직접 적은) 금액
const blank = v => v === "" || v === null || v === undefined;
const amt = o => blank(o.price) ? num(o.amount) : num(o.qty) * num(o.price);
function drawRows() {
  const tb = $("rows");
  tb.innerHTML = "";
  if (!items.length) items.push({ name: "", spec: "", qty: 1, unit: "개", price: "", amount: 0 });
  items.forEach((it, i) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><input data-k="name" style="min-width:56px"></td><td><input data-k="spec" style="width:40px"></td>
      <td><input data-k="qty" class="n" inputmode="numeric" style="width:30px"></td>
      <td><input data-k="unit" style="width:32px"></td>
      <td><input data-k="price" class="n" inputmode="numeric" style="width:54px" placeholder="공란"></td>
      <td><input data-k="amount" class="n" inputmode="numeric" style="width:60px" title="예상금액 (예상단가가 있으면 수량 × 예상단가)"></td>
      <td><button class="x" title="이 품목 삭제">✕</button></td>`;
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
const total = () => goodItems().reduce((a, o) => a + amt(o), 0);

/* ---------- 기안 제목·본문 (v0.6.0에서 다시 넣음) ---------- */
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
function build() {
  const head = `${form.year ? form.year + "학년도 " : ""}${form.project || "○○"}`;
  const sum = total();
  const goods = goodItems().filter(o => o.name.trim() !== "배송비");
  const first = form.label || goods[0]?.name || "○○";
  const itemLine = `${first}${goods.length > 1 ? ` 외 ${goods.length - 1}종` : ""}`;
  const vendor = (form.vendor || "").split(",").map(s => s.trim()).filter(Boolean).join(", ");
  const title = `${head} 물품 구입`;
  const L = [];
  if (form.fmt === "short") {
    L.push(`${head}에 필요한 물품을 다음과 같이 구입하고자 합니다.`);
    const sub = [`품목: ${itemLine}`, `금액: ${won(sum)}원`];
    if (vendor) sub.push(`시장조사처: ${vendor}.`);
    sub.forEach((t, i) => L.push(` ${i + 1}. ${t}`));
    L[L.length - 1] += "  끝.";
  } else {
    const refs = (form.refs || "").split("\n").map(s => s.trim()).filter(Boolean);
    if (refs.length === 1) L.push(`1. 관련: ${refs[0]}`);
    else if (refs.length > 1) { L.push("1. 관련"); refs.forEach((r, i) => L.push(`  ${LETTERS[i]}. ${r}`)); }
    L.push(`${refs.length ? 2 : 1}. ${head}에 필요한 물품을 다음과 같이 구입하고자 합니다.`);
    const sub = [`품목: ${itemLine}.`, `금액: 금${won(sum)}원(금${toKorean(sum)}원)`];
    if (vendor) sub.push(`시장조사처: ${vendor}.`);
    sub.forEach((t, i) => L.push(`  ${LETTERS[i]}. ${t}`));
    L.push("", "붙임  지출품의서 1부.  끝.");
  }
  return { title, body: L.join("\n"), sum };
}

function render() {
  const d = build();
  $("sum").textContent = won(d.sum);
  $("pvTitle").textContent = d.title;
  $("pvBody").textContent = d.body;
}
$("addRow").onclick = () => { items.push({ name: "", spec: "", qty: 1, unit: "개", price: "", amount: 0 }); drawRows(); save(); };
$("clearAll").onclick = () => {
  items = [];
  form = { ...form, project: "", label: "", vendor: "", budget: "" }; // 양식·학년도·관련은 그대로 둔다
  showForm(); drawRows(); render(); save(); say("readState", ""); say("fillState", "");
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
  items = read;
  const shop = shopName(host);
  if (shop) { form.vendor = shop; showForm(); }
  drawRows(); render(); save();
  const n = read.filter(o => o.name !== "배송비").length;
  say("readState", `품목 ${n}개를 읽었어요 (합계 ${won(read.reduce((a, o) => a + amt(o), 0))}원).\n[읽은 화면: ${tab.title || host}]`, "ok");
};

/* ---------- ② 에듀파인 품목내역 넣기 ---------- */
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

/* ---------- 제목·본문 넣기 (v0.6.0에서 다시 넣음) ---------- */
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

/* ---------- 에듀파인에서 고른 예산 이름 읽기 (v0.6.0에서 다시 넣음) ---------- */
async function readBudgetName(f) {
  const id = await focusId(f);
  if (!/^mainframe\./.test(id)) return "";
  const path = id.includes(".body.") ? id.split(".body.")[0] : id.replace(/:(input|textarea)$/, "");
  return (await nexa(f, "budgetName", [path]).catch(() => "")) || "";
}
function setBudget(name) { form.budget = name; $("budget").value = name; save(); }
$("readBudget").onclick = async () => {
  const f = await focusedFrame();
  if (!f) { say("fillState", "에듀파인 품의 화면에서 품목내역 칸을 한 번 클릭한 뒤 눌러 주세요.", "err"); return; }
  const name = await readBudgetName(f).catch(() => "");
  if (name) { setBudget(name); say("fillState", `예산 이름을 읽었어요: ${name}`, "ok"); }
  else say("fillState", "예산 이름을 찾지 못했어요. 에듀파인 위쪽 예산내역에서 예산을 고른 뒤, 품목내역 칸을 클릭하고 다시 눌러 주세요.", "err");
};

$("fillGrid").onclick = async () => {
  const list = goodItems();
  // 예상단가가 공란이면 비워 두고 예상금액만 넣는다
  const rows = list.map(o => [o.name, o.spec, String(num(o.qty)), o.unit, blank(o.price) ? "" : String(num(o.price)), String(amt(o))]);
  if (!rows.length) { say("fillState", "넣을 품목이 없어요.", "err"); return; }
  $("fillGrid").disabled = true;
  try {
    const f = await focusedFrame();
    if (!f) { say("fillState", "에듀파인 품목내역 첫 줄 '내용' 칸을 먼저 한 번 클릭한 뒤 눌러 주세요.", "err"); return; }
    let r = null;
    // 에듀파인(넥사크로) 표: 표에 연결된 데이터에 직접 넣는다
    try {
      const info = await chrome.tabs.sendMessage(f.tab.id, { type: "focusInfo" }, { frameId: f.frameId }).catch(() => null);
      const id = info && info.id || "";
      if (/^mainframe\./.test(id) && id.includes(".body.")) {
        const target = { tabId: f.tab.id, frameIds: [f.frameId] };
        await chrome.scripting.executeScript({ target, world: "MAIN", files: ["nexa.js"] });
        const [x] = await chrome.scripting.executeScript({ target, world: "MAIN",
          func: (p, rows, head) => window.__pumuiNexa.fill(p, rows, head), args: [id.split(".body.")[0], rows, HEAD] });
        const rep = x && x.result;
        if (rep && (rep.ok || (rep.failed && rep.failed.length))) r = { ok: !!rep.ok, report: rep };
      }
    } catch (e) {}
    // 안 되면 화면의 칸을 클릭해 넣는 방식
    if (!r) {
      try { r = await chrome.tabs.sendMessage(f.tab.id, { type: "fillGrid", rows }, { frameId: f.frameId }); }
      catch (e) { say("fillState", "에듀파인 화면과 연결하지 못했어요. 에듀파인 탭을 새로고침(F5)하고 다시 해 주세요.", "err"); return; }
    }
    const rep = (r && r.report) || {};
    const placed = Array.isArray(rep.placed) ? new Set(rep.placed).size : (rep.done || 0);
    const fails = rep.failed || [];
    // 예산 이름을 비워 두었으면 에듀파인에서 선택된 예산을 읽어 채운다
    if (placed && !(form.budget || "").trim()) { const name = await readBudgetName(f).catch(() => ""); if (name) setBudget(name); }
    if (placed && !fails.length) say("fillState", `품목 ${placed}줄을 넣었어요. 예상금액과 합계를 확인한 뒤 저장해 주세요.`, "ok");
    else if (placed) say("fillState", `품목 ${placed}줄을 넣었어요. 직접 확인할 곳: ${fails.join(" / ")}`, "err");
    else say("fillState", (fails.length ? fails.join(" / ") + ". " : "") + "품목내역을 넣지 못했어요. [행추가 +]를 한 번 누르고 첫 줄 '내용' 칸을 클릭한 뒤 다시 눌러 주세요.", "err");
  } finally {
    $("fillGrid").disabled = false;
  }
};

/* ---------- 엑셀 (v0.6.0에서 다시 넣음) ---------- */
function download(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
// 품목내역 엑셀: 에듀파인 품목내역의 [파일 ↑]로 올릴 수 있는 모양 (예상단가가 공란이면 비워 둠)
$("xlsx").onclick = () => {
  const list = goodItems();
  if (!list.length) { say("fillState", "표에 품목이 없어요.", "err"); return; }
  const rows = list.map(o => [o.name, o.spec, num(o.qty), o.unit, blank(o.price) ? "" : num(o.price), amt(o)]);
  const ws = XLSX.utils.aoa_to_sheet([HEAD, ...rows]);
  ws["!cols"] = [{ wch: 44 }, { wch: 16 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 12 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "품목내역");
  download(`품목내역_${today()}.xlsx`, new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: XLSX_TYPE }));
  say("fillState", "품목내역 엑셀을 받았어요. 에듀파인 품목내역의 [파일 ↑]로 올릴 수 있어요.", "ok");
};
// 품의 내용 엑셀: 날짜·예산·기안 제목·시장조사처와 품목, 합계 + 기안문 시트
$("exportList").onclick = () => {
  const list = goodItems();
  if (!list.length) { say("fillState", "표에 품목이 없어요.", "err"); return; }
  const d = build(), day = today(), budget = (form.budget || "").trim(), vendor = form.vendor || "";
  const rows = list.map(o => [day, budget, d.title, o.name, o.spec || "", num(o.qty), o.unit, blank(o.price) ? "" : num(o.price), amt(o), vendor]);
  const ws1 = XLSX.utils.aoa_to_sheet([["날짜", "예산", "기안 제목", "내용", "규격", "수량", "단위", "예상단가", "예상금액", "시장조사처"], ...rows,
    ["", "", "", "합계", "", "", "", "", d.sum, ""]]);
  ws1["!cols"] = [{ wch: 11 }, { wch: 22 }, { wch: 34 }, { wch: 44 }, { wch: 14 }, { wch: 6 }, { wch: 6 }, { wch: 10 }, { wch: 12 }, { wch: 14 }];
  const ws2 = XLSX.utils.aoa_to_sheet([["기안 제목"], [d.title], [], ["기안 본문"], ...d.body.split("\n").map(l => [l])]);
  ws2["!cols"] = [{ wch: 80 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, "품의 목록");
  XLSX.utils.book_append_sheet(wb, ws2, "기안문");
  const tag = budget ? "_" + budget.split(" / ").pop().replace(/[\\/:*?"<>|]/g, "").slice(0, 20) : "";
  download(`품의_${day}${tag}.xlsx`, new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: XLSX_TYPE }));
  say("fillState", "품의 내용 엑셀을 저장했어요.", "ok");
};

load();
