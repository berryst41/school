// AI 없이 장바구니 읽기 (무료).
// 장바구니 페이지 안에서 실행된다. 쿠팡·G마켓·11번가·아이스크림몰처럼
// 상품마다 체크칸이 하나씩 있는 장바구니를 읽는다.
// 이 파일은 함수 하나만 정의하고, 옆 창이 chrome.scripting으로 페이지에 넣어 실행한다.
function pumuiReadCart() {
  const PRICE = /([\d]{1,3}(?:,\d{3})+|\d+)\s*원/;
  const toNum = s => Number(String(s).replace(/[^\d]/g, "")) || 0;
  const SKIP = /^(옵션|삭제|선택|쿠폰|적립|무료배송|로켓|도착|내일|오늘|모레|한달구매|품절|수량|변경|장바구니|구매|바로\s*구매|주문|할인|판매자|상품금액|주문금액|할인금액|배송비|단일상품|전체|타임딜|프로모션|최저가|찜하기|상품명\s*[:：]?$|\(|[-−+%×x⊖⊕]|[★☆♡♥×])|^[\d,:.\s]+(원|개|%)?$|도착|적립|구매하기|추가 시|이상 주문|원 이상|배송 상품|옵션\/수량|남은\s*시간|툴팁|적용\s*대상|조건\s*안\s*됨|쿠폰\s*할인|시간\s*남음/;
  const BADCTX = /적립|할인금액|쿠폰|배송비|추가 시|이상 주문|원 이상|무료배송|상품금액|주문합계|정가/;
  // 상품명 안에 "+N페이2000원"처럼 금액이 섞일 수 있어, 짧은 줄만 금액 줄로 본다
  const okName = l => l.length >= 4 && !SKIP.test(l) && !(PRICE.test(l) && l.length < 20) && !/\/\s*\d+\s*개\s*$/.test(l);
  const textOf = el => (el.innerText || el.textContent || "");
  const linesOf = el => textOf(el).split("\n").map(s => s.trim()).filter(Boolean);
  const hasPrice = el => textOf(el).replace(/([\d,]+)\s*\n\s*원/g, "$1원").split("\n").some(l => PRICE.test(l) && l.trim().length < 20);

  const boxes = [...document.querySelectorAll("input[type=checkbox]")];
  const boxCount = el => boxes.filter(b => el.contains(b)).length;

  // 1) 상품 묶음: 체크칸에서 위로 올라가며 가격과 상품명이 처음 보이는 덩어리.
  //    다른 체크칸을 품게 되면 더 올라가지 않는다(옆 상품과 섞이지 않게).
  function blockOf(anchor) {
    let el = anchor;
    while (el.parentElement && el.parentElement !== document.body && boxCount(el.parentElement) <= 1) {
      el = el.parentElement;
      if (hasPrice(el) && linesOf(el).some(okName)) return el;
    }
    return null;
  }
  let anchors = boxes;
  let blocks = anchors.map(b => [b, blockOf(b)]).filter(([, bl]) => bl);
  // 체크칸이 없는 장바구니: 수량 칸을 기준으로
  if (!blocks.length) {
    anchors = [...document.querySelectorAll("input[type=number], input[title*=수량], input[class*=qty], input[class*=quantity], input[name*=qty]")];
    const qCount = el => anchors.filter(q => el.contains(q)).length;
    blocks = anchors.map(a => {
      let el = a;
      while (el.parentElement && el.parentElement !== document.body && qCount(el.parentElement) <= 1) {
        el = el.parentElement;
        if (hasPrice(el) && linesOf(el).some(okName)) return [null, el];
      }
      return [null, null];
    }).filter(([, bl]) => bl);
  }

  const isStruck = (node, stop) => {
    for (let el = node; el && el !== stop; el = el.parentElement) {
      if (/^(DEL|S|STRIKE)$/.test(el.tagName)) return true;
      if (getComputedStyle(el).textDecorationLine.includes("line-through")) return true;
    }
    return false;
  };

  const items = [];
  const notes = [];
  const used = new Set();
  for (const [box, block] of blocks) {
    if (used.has(block)) continue;
    used.add(block);
    if (box && !box.checked) continue; // 선택 해제된 상품은 뺀다
    const lines = linesOf(block);

    // 상품명: 링크·이름 칸 중 가장 긴 것, 없으면 상품명처럼 보이는 가장 긴 줄
    //   (링크 안에 "브랜드" 줄과 "상품명" 줄이 같이 있을 수 있어 줄마다 본다)
    const cand = [...block.querySelectorAll("a, [class*=name], [class*=title]")]
      .flatMap(e => linesOf(e)).filter(okName);
    const name = ((cand.sort((a, b) => b.length - a.length)[0]) ||
                 (lines.filter(okName).sort((a, b) => b.length - a.length)[0]) || "")
                 .replace(/^상품명\s*[:：]\s*/, "");
    if (!name) continue;
    // 할인쿠폰 목록(체크칸 + "1,000원" + "7,000원 이상 구매 시")은 상품이 아니다: 수량 칸이 없고 쿠폰 문구가 있으면 뺀다
    const hasQtyBox = block.querySelector("input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select");
    if (!hasQtyBox && /쿠폰|적용\s*대상|조건\s*안\s*됨|이상\s*(구매|장바구니)|할인\s*받기/.test(lines.join(" "))) continue;
    // 상품 한 줄 전체(배송비 칸까지): 체크칸 하나만 품는 가장 바깥 덩어리
    let row = block;
    if (box) while (row.parentElement && row.parentElement !== document.body && boxCount(row.parentElement) <= 1) row = row.parentElement;

    // 수량: 입력칸 → "/ 3개" → "수량 3" → 1
    let qty = 0;
    for (const q of block.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select")) {
      const v = String(q.value).trim();
      if (/^\d{1,4}$/.test(v) && Number(v) > 0) { qty = Number(v); break; }
    }
    const all = lines.join("\n");
    if (!qty) { const m = all.match(/\/\s*(\d+)\s*개/) || all.match(/수량\s*[:：]?\s*(\d+)/); if (m) qty = Number(m[1]); }
    if (!qty) qty = 1;

    // 규격(옵션)
    let spec = "";
    const oi = lines.findIndex(l => /^옵션(\s*[:：]?\s*)$|^옵션(\s*[:：]|\s)/.test(l));
    if (oi >= 0) {
      spec = lines[oi].replace(/^옵션\s*[:：]?\s*/, "");
      if (!spec && lines[oi + 1] && !PRICE.test(lines[oi + 1])) spec = lines[oi + 1]; // "옵션" / "그레이/3단"이 다른 칸
    }
    else {
      const sl = lines.find(l => /\S\s*\/\s*\d+\s*개\s*$/.test(l));
      if (sl) spec = sl.replace(/\s*\/\s*\d+\s*개\s*$/, "").trim();
    }
    if (/^단일\s*상품$/.test(spec)) spec = "";

    // 가격: 줄그은 정가 등을 뺀 금액 중 가장 큰 것 = 그 품목의 최종 금액(예상금액).
    // "1개당 3,438원"은 쓰지 않는다: 한 상자(묶음) 안의 낱개 값일 수 있어서,
    // 예상단가는 항상 최종 금액 ÷ 수량으로 계산한다.
    let unit = 0;
    const per = null;
    {
      const prices = [];
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let t;
      while ((t = walker.nextNode())) {
        const p = t.parentElement;
        if (!p || isStruck(p, block)) continue;
        // 화면에 안 보이는 글자(접힌 안내창·툴팁 등)의 금액은 읽지 않는다
        if (!p.getClientRects().length) continue;
        const cs = getComputedStyle(p);
        if (cs.visibility === "hidden" || cs.opacity === "0") continue;
        const ctx = textOf(p.closest("li, div, p, dd, td, dl") || p);
        if (BADCTX.test(ctx) && !/^\s*[\d,]+\s*원?\s*$/.test(ctx)) continue;
        // 바로 바깥 칸에 "이상 구매 시", "최대", "할인받기" 같은 말이 붙은 금액도 가격이 아니다
        const outer = textOf(p.parentElement && p.parentElement.parentElement || p);
        if (outer.length < 60 && /이상|최대|할인\s*받기|혜택|구매\s*시/.test(outer)) continue;
        let txt = t.textContent;
        if (txt.trim().length > 20) continue; // 상품명·설명 속 금액은 가격이 아니다
        // "9,800" 과 "원"이 다른 칸에 나뉜 경우
        if (/^\s*[\d,]+\s*$/.test(txt)) {
          const nx = (t.nextSibling && t.nextSibling.textContent) || (p.nextSibling && p.nextSibling.textContent) || "";
          if (/^\s*원/.test(nx)) txt += "원";
        }
        const m = txt.match(PRICE);
        if (m) prices.push({ v: toNum(m[1]), lab: (p.closest("div, dd, li, td") || p).parentElement?.textContent || "" });
      }
      // "할인모음가 15,700원 / 판매가 17,440원"처럼 이름표가 붙어 있으면 실제 내는 값(할인가)을 쓴다
      const DISC = /할인\s*(모음)?\s*가|할인\s*적용\s*가|쿠폰\s*적용\s*가|혜택가|최종\s*(판매)?\s*가|구매\s*가/;
      const own = o => o.lab.length < 40 ? o.lab : "";
      const disc = prices.filter(o => DISC.test(own(o)));
      const use = disc.length ? disc : prices;
      unit = use.length ? Math.max(...use.map(o => o.v)) : 0;
    }
    if (!unit) notes.push(`${name.slice(0, 15)}… 가격을 못 찾음`);
    // shown: 화면에 보이는 금액. "1개당"이 없으면 보통 그 품목의 합계(수량×단가)다.
    items.push({ name, spec, qty, unit: "개", shown: unit, per: !!per, row });
  }

  // 같은 상품명이라도 장바구니에 따로 담긴 줄(옵션·판매자가 다를 수 있음)은 모두 읽는다
  const uniq = items;

  // 배송비, 화면에 보이는 금액들(합계 확인용)
  const page = textOf(document.body);
  // "배송비 조건부무료 / 300,000원 이상 구매 시 무료"처럼 무료 '조건' 금액은 배송비가 아니다.
  // 합계 칸("총 배송비", "배송비 합계", "예상 배송비")이 있으면 그 값을 먼저 쓴다.
  let shipping = 0;
  const totalShip = [], otherShip = [];
  const SHIP = /(총\s*|예상\s*)?배송비(\s*합계)?([^\d\n]{0,10})\n?\s*\+?\s*([\d,]+)\s*원([^\n]{0,20})/g;
  for (const m of page.matchAll(SHIP)) {
    const between = m[3] || "", after = m[5] || "", v = toNum(m[4]);
    if (!v) continue;
    if (/조건|무료|이상|기준/.test(between)) continue;            // "배송비 조건부무료 300,000원…"
    if (/^\s*(이상|미만|초과|구매\s*시|주문\s*시|부터)/.test(after)) continue; // "…원 이상 구매 시 무료"
    (m[1] || m[2] ? totalShip : otherShip).push(v);
  }
  if (totalShip.length) shipping = Math.max(...totalShip);
  else if (otherShip.length) {
    // 쇼핑몰마다 같은 배송비가 여러 번 보이므로, 가장 많이 나온 값을 쓴다(같으면 작은 값)
    const cnt = {};
    otherShip.forEach(v => cnt[v] = (cnt[v] || 0) + 1);
    shipping = Number(Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a - b)[0]);
  }
  const pagePrices = [...new Set([...page.matchAll(/([\d]{1,3}(?:,\d{3})+|\d+)\s*원/g)].map(m => toNum(m[1])))];

  // ----- 배송비: 업체(판매자)·상품마다 따로 매긴다 -----
  const SHIP1 = /배송비([^\d\n]{0,10})\n?\s*\+?\s*([\d,]+)\s*원([^\n]{0,20})/g;
  const shipIn = text => {
    for (const m of text.matchAll(SHIP1)) {
      const v = toNum(m[2]);
      if (/조건|무료|이상|기준/.test(m[1] || "")) continue;
      if (/^\s*(이상|미만|초과|구매\s*시|주문\s*시|부터)/.test(m[3] || "")) continue;
      return v;
    }
    if (/무료\s*배송|배송비\s*무료/.test(text)) return 0;
    return null; // 이 안에는 배송비 정보가 없음
  };
  const rows = uniq.map(o => o.row);
  // 묶음 칸에서 다른 상품 줄을 뺀 글자(판매자 머리글·묶음 배송비 칸)
  const outsideRows = anc => {
    const out = [], w = document.createTreeWalker(anc, NodeFilter.SHOW_TEXT);
    let t;
    while ((t = w.nextNode())) {
      if (rows.some(r => r.contains(t))) continue;
      const p = t.parentElement;
      if (!p || !p.getClientRects().length) continue;
      out.push(t.textContent.trim());
    }
    return out.filter(Boolean).join("\n");
  };
  let anyShipInfo = false;
  // "2개 상품 함께 주문시 묶음 배송비 3,000원": 그 바로 위 상품들에 묶음당 한 번만 매긴다
  const BUNDLE = /묶음\s*배송비[^\d\n]{0,10}\n?\s*([\d,]+)\s*원|묶음\s*배송비\s*무료/;
  const bEls = [...document.body.querySelectorAll("*")].filter(e => {
    const t = e.innerText || "";
    return t.length < 80 && BUNDLE.test(t) && e.getClientRects().length && !rows.some(r => r.contains(e));
  });
  for (const be of bEls.filter(e => !bEls.some(d => d !== e && e.contains(d)))) {
    const t = be.innerText, m = t.match(BUNDLE), v = m[1] ? toNum(m[1]) : 0;
    const before = uniq.filter(o => !o.group && (o.row.compareDocumentPosition(be) & Node.DOCUMENT_POSITION_FOLLOWING));
    const cnt = t.match(/(\d+)\s*개\s*상품/);
    let members = [];
    if (cnt) members = before.slice(-Number(cnt[1]));
    else {
      let anc = be.parentElement;
      while (anc && anc !== document.body && !before.some(o => anc.contains(o.row))) anc = anc.parentElement;
      if (anc && anc !== document.body) members = before.filter(o => anc.contains(o.row));
    }
    if (!members.length) continue;
    members.forEach(o => { o.ship = v; o.group = be; });
    anyShipInfo = true;
  }
  for (const o of uniq) {
    if (o.group) continue; // 묶음 배송비가 이미 정해짐
    o.ship = shipIn(textOf(o.row));
    if (o.ship !== null) { anyShipInfo = true; continue; }
    // 그 상품 줄에 없으면 같은 판매자 묶음에서 찾는다(묶음 배송비는 묶음당 한 번)
    for (let anc = o.row.parentElement, up = 0; anc && anc !== document.body && up < 8; anc = anc.parentElement, up++) {
      if (boxes.length > 2 && boxCount(anc) >= boxes.length) break; // 장바구니 전체까지 올라가면 멈춘다
      const v = shipIn(outsideRows(anc));
      if (v !== null) { o.ship = v; o.group = anc; anyShipInfo = true; break; }
    }
  }
  // 상품별 배송비를 하나도 못 찾으면, 화면 전체의 배송비를 한 줄로 쓴다
  if (anyShipInfo) shipping = 0;
  const tooBig = v => v > 100000;
  const shipAll = anyShipInfo
    ? uniq.reduce((a, o, i) => a + (o.ship > 0 && !tooBig(o.ship) && (!o.group || uniq.findIndex(x => x.group === o.group) === i) ? o.ship : 0), 0)
    : shipping;

  // ----- 금액: 화면에 보이는 금액을 품목의 예상금액(합계)으로 본다 -----
  // "1개당"이 있으면 그것이 단가. 아니면 보이는 금액 = 예상금액, 예상단가 = 예상금액 ÷ 수량(나누어떨어지지 않으면 비움)
  uniq.forEach(o => { o.amount = o.per ? o.shown * o.qty : o.shown; });
  // 다만 화면의 총액과 맞춰 보아, 보이는 금액이 1개 값이었던 것이 확실하면 그쪽을 쓴다
  const amb = uniq.filter(o => !o.per && o.qty > 1 && o.shown > 0).slice(0, 10);
  if (amb.length) {
    const fixed = uniq.filter(o => !amb.includes(o)).reduce((a, o) => a + o.amount, 0);
    let pick = -1;
    for (let mask = 0; mask < (1 << amb.length) && pick < 0; mask++) {
      const t = fixed + amb.reduce((a, o, i) => a + (mask >> i & 1 ? o.shown * o.qty : o.shown), 0);
      if (pagePrices.includes(t) || (shipAll && pagePrices.includes(t + shipAll))) pick = mask;
    }
    if (pick > 0) amb.forEach((o, i) => { if (pick >> i & 1) o.amount = o.shown * o.qty; });
  }
  uniq.forEach(o => { o.price = o.per ? o.shown : (o.qty && o.amount % o.qty === 0 ? o.amount / o.qty : ""); });

  // ----- 결과: 품목 바로 아래에 그 품목(또는 묶음)의 배송비 줄 -----
  const short = n => n.length > 14 ? n.slice(0, 14) + "…" : n;
  const shipRow = (v, label) => ({ name: "배송비", spec: label, qty: 1, unit: "건", price: v, amount: v });
  const out = [];
  uniq.forEach((o, i) => {
    out.push({ name: o.name, spec: o.spec, qty: o.qty, unit: o.unit, price: o.price, amount: o.amount });
    if (!(o.ship > 0)) return;
    if (tooBig(o.ship)) { if (!o.group || uniq.findIndex(x => x.group === o.group) === i) notes.push(`${short(o.name)} 배송비 ${o.ship.toLocaleString()}원은 잘못 읽은 것 같아 넣지 않았어요`); return; }
    if (!o.group) { out.push(shipRow(o.ship, short(o.name))); return; }
    const members = uniq.filter(x => x.group === o.group);
    if (members[members.length - 1] === o) out.push(shipRow(o.ship, short(members[0].name) + (members.length > 1 ? ` 외 ${members.length - 1}` : "")));
  });
  if (!anyShipInfo && shipping > 0) {
    const goodsSum = uniq.reduce((a, o) => a + o.amount, 0);
    if (tooBig(shipping) || (goodsSum && shipping > goodsSum)) notes.push(`배송비 ${shipping.toLocaleString()}원은 잘못 읽은 것 같아 넣지 않았어요`);
    else out.push(shipRow(shipping, ""));
  }
  // 못 읽었을 때 원인을 찾기 위한 숫자: 체크칸 수, 상품 묶음 수, 체크된 상품 수
  const diag = { boxes: boxes.length, blocks: blocks.length, checked: blocks.filter(([b]) => !b || b.checked).length, items: uniq.length };
  return { items: out, pagePrices, notes, diag };
}
