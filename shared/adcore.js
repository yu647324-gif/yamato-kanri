// CRM（crm/index.html）と会計ノート（index.html）が両方で使う計算。
// 入金の一覧・広告配信の状態・配信の1か月の数え方は、必ずここの1か所だけに書く（画面ごとに書くと数字が食い違う）。
// 画面やデータベースには触らない。直したら、両方の index.html の import の ?v= を上げる。
// 商材の名前を分ける（SNS広告が入っているかの判定にだけ使う）
const splitNames = v => String(v || '').split('、').map(x => x.trim()).filter(Boolean);

export const PHASES = [
  { key: 'lead',         label: '未対応',           cls: 'prospect',     group: 'lead' },
  { key: 'appo',         label: 'アポ取得',         cls: 'appo',         group: 'lead' },
  { key: 'hold',         label: '保留',             cls: 'prospect',     group: 'lead' },
  { key: 'order',        label: '受注',             cls: 'init_unpaid',  group: 'active' },
  { key: 'init_unpaid',  label: '初期費用入金待ち',  cls: 'init_unpaid',  group: 'active' },
  { key: 'init_paid',    label: '初期費用入金済',   cls: 'init_paid',    group: 'active' },
  { key: 'm1_unpaid',    label: '1ヶ月目入金待ち',  cls: 'm1_unpaid',    group: 'active' },
  { key: 'm1_paid',      label: '1ヶ月目入金済',    cls: 'm1_paid',      group: 'active' },
  { key: 'm2_unpaid',    label: '2ヶ月目入金待ち',  cls: 'm2_unpaid',    group: 'active' },
  { key: 'm2_paid',      label: '2ヶ月目入金済',    cls: 'm2_paid',      group: 'active' },
  { key: 'm3_unpaid',    label: '3ヶ月目入金待ち',  cls: 'm3_unpaid',    group: 'active' },
  { key: 'm3_paid',      label: '3ヶ月目入金済',    cls: 'm3_paid',      group: 'active' },
  { key: 'continuing',   label: '4ヶ月目以降継続',   cls: 'continuing',   group: 'active' },
  { key: 'cancelled',    label: '解約',             cls: 'cancelled',    group: 'closed' },
  { key: 'lost',         label: '失注/断り',         cls: 'closed_lost',  group: 'closed' }
];
export const PHASE_MAP = Object.fromEntries(PHASES.map(p => [p.key, p]));
// 過去バージョンが書いた 'appo' / 'deal' も取引先として扱う
export function recKind(r) { return normalizeKind(r.kind, r.phase); }
export function inferKind(phase) {
  return phase === 'lead' ? 'lead' : 'account';
}
export function normalizeKind(k, phase) {
  if (k === 'lead') return 'lead';
  if (k) return 'account';
  return inferKind(phase);
}
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};
export function addMonths(dateStr, months) {
  if (!dateStr) return '';
  const d = new Date(dateStr); if (isNaN(d)) return '';
  d.setMonth(d.getMonth() + months);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
export function fmtDate(s) {
  if (!s) return '—';
  const d = new Date(s); if (isNaN(d)) return '—';
  return `${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')}`;
}
export const PROD_STAGES = [
  { key: 'order',      label: '受注',           icon: '📝' },
  { key: 'init_paid',  label: '初期費用入金',   icon: '💴' },
  { key: 'hearing',    label: '制作ヒアリング', icon: '🗣' },
  { key: 'production', label: '制作',           icon: '🛠' },
  { key: 'delivered',  label: '納品',           icon: '📦' },
  { key: 'started',    label: '契約スタート',   icon: '🚀' }
];
export const PROD_STAGE_KEYS = PROD_STAGES.map(x => x.key);
export const PROD_MANUAL = ['hearing', 'production', 'delivered', 'started'];
export const PLAN_TYPES = {
  'none':         { label: 'なし(リードのみ)',     hasInit: false, hasMonthly: false },
  'full':         { label: '初期費用+月費×3',       hasInit: true,  hasMonthly: true  },
  'init_only':    { label: '初期費用のみ',           hasInit: true,  hasMonthly: false },
  'monthly_only': { label: '月費のみ(3ヶ月)',      hasInit: false, hasMonthly: true  },
  'full_support': { label: 'フルサポート',           hasInit: true,  hasMonthly: true  }
};
// 契約スタート待ち（段階を記録している契約で、まだスタートしていない）。この間は月額の期限を出さない
export function waitingStart(rec) {
  return !!rec && typeof rec.prodStage === 'string' && PROD_STAGE_KEYS.includes(rec.prodStage) && rec.prodStage !== 'started'
    && !!PHASE_MAP[rec.phase] && PHASE_MAP[rec.phase].group === 'active';
}
export function addOrdersOf(rec) { return Array.isArray(rec && rec.addOrders) ? rec.addOrders.filter(o => o && o.dealId) : []; }
// ---- 初期費用の分割 ----
// 1回分ずつ split_<id> = { amount, due, paid_date, n } の項目で持つ（配列にしない: 同時に2人が別の回を入金済みにしても、片方が消えないように）。
// 1件目は取引先に、追加受注はその受注（addOrders の1件）に付ける。「全部入金されたか」は保存せず、毎回ここで計算する。
const PART_KEY = /^split_([a-z0-9]{1,24})$/, CHARGE_KEY = /^charge_([a-z0-9]{1,24})$/;
const yenInt = v => { const x = Math.round(Number(v)); return Number.isSafeInteger(x) && x > 0 ? x : 0; };
const dayOr = v => (typeof v === 'string' && adbParse(v.slice(0, 10)) ? v.slice(0, 10) : '');   // 実在する日付だけ
export function splitPartsOf(o) {
  return Object.keys(o || {}).map(k => { const m = PART_KEY.exec(k), p = o[k]; return m && p && typeof p === 'object' && yenInt(p.amount) ? { id: m[1], amount: yenInt(p.amount), due: dayOr(p.due), paid_date: dayOr(p.paid_date), n: Number(p.n) || 0 } : null; })
    .filter(Boolean).sort((x, y) => x.n - y.n || (x.id < y.id ? -1 : 1));
}
// 初期費用と分割の合計の差（プラス: まだ分けていない残り / マイナス: 分けすぎ）
export function splitGap(o) { return Math.round(Number(o && o.init_amount) || 0) - splitPartsOf(o).reduce((s, p) => s + p.amount, 0); }
// 初期費用が全部入金された日（まだなら ''）。分割の時は最後の回の入金日
export function initPaidDate(o) {
  const ps = splitPartsOf(o);
  if (!ps.length) return (o && o.init_paid_date) || '';
  if (splitGap(o) > 0 || ps.some(p => !p.paid_date)) return '';
  return ps.map(p => p.paid_date).sort().pop();
}
// 初期費用の入金の行（分割なし=1行、分割あり=回数分＋まだ分けていない残り）。key は init / init~<id> / init~rest
function initPayRows(o, keyBase, suffix, extra) {
  const ps = splitPartsOf(o), total = Number(o.init_amount) || 0;
  if (!ps.length) return total > 0 ? [{ kind: `初期費用${suffix}`, amount: total, due: o.init_due || '', paid: o.init_paid_date || '', isPaid: !!o.init_paid_date, key: keyBase, monthIndex: 0, ...extra }] : [];
  const rows = ps.map((p, i) => ({ kind: `初期費用 ${i + 1}/${ps.length}回目${suffix}`, amount: p.amount, due: p.due, paid: p.paid_date, isPaid: !!p.paid_date, key: `${keyBase}~${p.id}`, monthIndex: 0, split: true, ...extra }));
  const gap = splitGap(o);
  if (gap > 0) rows.push({ kind: `初期費用 残り${suffix}`, amount: gap, due: '', paid: '', isPaid: false, key: `${keyBase}~rest`, monthIndex: 0, split: true, ...extra });
  return rows;
}
// ---- 違約金・その他の請求 ---- 取引先に charge_<id> = { type, label, amount, due, paid_date, memo, n } で持つ。解約した後も請求が残る
export const CHARGE_TYPES = { penalty: '違約金', initrest: '初期費用の残り', extra: '追加作業', other: 'その他' };
export function chargesOf(rec) {
  return Object.keys(rec || {}).map(k => { const m = CHARGE_KEY.exec(k), x = rec[k]; return m && x && typeof x === 'object' && yenInt(x.amount)
    ? { ...x, id: m[1], type: CHARGE_TYPES[x.type] ? x.type : 'other', label: ((typeof x.label === 'string' && x.label) || CHARGE_TYPES[x.type] || 'その他の請求').slice(0, 60), amount: yenInt(x.amount), due: dayOr(x.due), paid_date: dayOr(x.paid_date), n: Number(x.n) || 0 } : null; })
    .filter(Boolean).sort((x, y) => x.n - y.n || (x.id < y.id ? -1 : 1));
}
// ---- 返金 ---- 取引先に refund_<id> = { amount, due（返金する予定日）, done_date（返金した日）, method, reason, n } で持つ。入金の記録には触らない
const REFUND_KEY = /^refund_([a-z0-9]{1,24})$/;
export const REFUND_METHODS = { bank: '銀行振込', stripe: 'Stripe', cash: '現金', other: 'その他' };
export function refundsOf(rec) {
  return Object.keys(rec || {}).map(k => { const m = REFUND_KEY.exec(k), x = rec[k]; return m && x && typeof x === 'object' && yenInt(x.amount)
    ? { id: m[1], amount: yenInt(x.amount), due: dayOr(x.due), done_date: dayOr(x.done_date), method: Object.hasOwn(REFUND_METHODS, x.method) ? x.method : 'other', reason: typeof x.reason === 'string' ? x.reason.slice(0, 300) : '', n: Number(x.n) || 0 } : null; })
    .filter(Boolean).sort((x, y) => x.n - y.n || (x.id < y.id ? -1 : 1));
}
function chargePayments(rec) {
  return chargesOf(rec).map(x => ({ kind: x.label, amount: x.amount, due: x.due, paid: x.paid_date, isPaid: !!x.paid_date, key: `c:${x.id}`, monthIndex: 0, charge: true, chargeId: x.id }));
}
// ---- 月額の支払い日の指定 ---- payday_<月> = { date, once, eom, base }。once: その月だけ / なし: その月から毎月同じ日（eom: 毎月末）。
// base = { date, eom }: 「この月だけ」にする前に、その月から毎月と決めてあった日（次の月からはこちらで数える）。
// from: 指定した時にまだ払われていなかった最初の月（4ヶ月目以降）。先の月だけ指定しても、その月を一覧から飛ばさないため
const PAYDAY_KEY = /^payday_(\d{1,3})$/;
export function paydaysOf(o) {
  return Object.keys(o || {}).map(k => { const m = PAYDAY_KEY.exec(k), x = o[k]; return m && Number(m[1]) >= 1 && x && typeof x === 'object' && dayOr(x.date) ? { m: Number(m[1]), date: dayOr(x.date), once: x.once === true, eom: x.eom === true, base: x.once === true && x.base && typeof x.base === 'object' && dayOr(x.base.date) ? { date: dayOr(x.base.date), eom: x.base.eom === true } : null, from: Number.isInteger(x.from) && x.from >= 4 && x.from < Number(m[1]) ? x.from : Number(m[1]) } : null; }).filter(Boolean).sort((a, b) => a.m - b.m);
}
// k ヶ月目の、指定した支払い日（指定が無ければ ''）
export function paydayDue(o, k) {
  const list = paydaysOf(o), own = list.find(x => x.m === k);
  if (own) return own.date;
  const last = list.filter(x => (!x.once || x.base) && x.m < k).pop();
  if (!last) return '';
  const a = { m: last.m, ...(last.base || last) };
  if (!a.eom) return adbCycleStart(a.date, k - a.m + 1);
  const d = adbCycleStart(`${a.date.slice(0, 8)}01`, k - a.m + 1), q = adbParse(d);
  return q ? adbStr(q.y, q.m, adbDim(q.y, q.m)) : '';
}
// 4ヶ月目以降の、次に払ってもらう月。支払い日を指定した契約は、まだ払われていない最初の月（期限が過ぎても次の月に飛ばさない）と、
// その月を先に延ばした間に期限が来る月も出す（請求が隠れないように）
function nextMonthsOf(o, elapsed, start) {
  const ds = paydaysOf(o), unpaid = n => { while (o[`m${n}_paid_date`] && n < 600) n++; return n; };
  // 支払い日の指定が無い契約: 最後に払われた月の次から、今日までに期限が来ている月と、その次の1つ（未入金の月を飛ばして次の月だけを出さない）
  if (!ds.length) {
    const last = Math.max(3, ...Object.keys(o).map(k => /^m(\d{1,3})_paid_date$/.exec(k)).filter(m => m && o[m[0]]).map(m => Number(m[1]))), f = unpaid(last + 1), late = monthsUntil(o, start, f + 1, todayStr()), out = [f, ...late], end = out[out.length - 1];
    if (addMonths(start, end) <= todayStr()) out.push(unpaid(end + 1));   // 期限が過ぎた物だけの時は、これから来る1つも出す
    const near = addMonths(todayStr(), -2), holes = []; for (let k = 4; k < last; k++) if (!o[`m${k}_paid_date`] && addMonths(start, k) >= near) holes.push(k);
    return [...holes, ...out];
  }
  const due = k => paydayDue(o, k) || addMonths(start, k), first = unpaid(Math.max(4, Math.min(...ds.map(x => x.from), elapsed + 1))), out = [first];
  const res = out.concat(monthsUntil(o, start, first + 1, [todayStr(), due(first)].sort().pop()));
  if (res.every(k => due(k) <= todayStr())) res.push(unpaid(Math.max(...res) + 1));   // 期限が過ぎた物だけの時は、これから来る1つも出す
  return res;
}
// from ヶ月目から後で、until までに期限が来る未入金の月（途中に先へ延ばした月があっても、その後ろを見落とさない）
function monthsUntil(o, start, from, until) {
  const lastSet = Math.max(0, ...paydaysOf(o).map(x => x.m)), out = [];
  for (let k = from; k < 600 && out.length < 60; k++) {
    const d = paydayDue(o, k) || addMonths(start, k); if (!d) break;
    if (d > until) { if (k > lastSet) break; continue; }
    if (!o[`m${k}_paid_date`]) out.push(k);
  }
  return out;
}
// 1〜3ヶ月目を4ヶ月目以降の期限より後に延ばした時、その間に期限が来る月も出す（3ヶ月目の入金前でも請求が隠れないように）
function monthsPast3(o, start) {
  const ds = paydaysOf(o); if (!ds.length) return [];
  const late = [1, 2, 3].filter(m => !o[`m${m}_paid_date`]).map(m => paydayDue(o, m)).filter(Boolean).sort().pop();
  return late ? monthsUntil(o, start, 4, late) : [];
}
export function paidMonthsFrom(obj, from) {
  return Object.keys(obj || {}).map(k => /^m(\d+)_paid_date$/.exec(k)).filter(m => m && Number(m[1]) >= from && obj[m[0]]).map(m => Number(m[1])).sort((a, b) => a - b);
}
export function monthsSince(start) {
  const s0 = new Date(start); const t = new Date();
  if (isNaN(s0)) return 0;
  return (t.getFullYear() - s0.getFullYear()) * 12 + (t.getMonth() - s0.getMonth());
}
export function addOrderLabel(o) { const t = String(o.dealName || o.product || '追加'); return t.length > 16 ? t.slice(0, 16) + '…' : t; }
export function addOrderPayments(rec) {
  const list = [];
  addOrdersOf(rec).forEach(o => {
    const label = addOrderLabel(o);
    const start = o.contract_start || o.orderDate || todayStr();
    list.push(...initPayRows(o, `x:${o.dealId}:init`, `（${label}）`, { addOrder: true, dealId: o.dealId }));
    if (Number(o.monthly_amount) > 0) {
      const amt = Number(o.monthly_amount) || 0;
      const item = (m, paid) => ({
        kind: `${m}ヶ月目（${label}）`, amount: amt, due: paydayDue(o, m) || (!paid && aoWaitingStart(rec, o) ? '' : (o[`m${m}_due`] || addMonths(start, m))), waitStart: !paid && aoWaitingStart(rec, o) && !paydayDue(o, m),
        paid: paid || '', isPaid: !!paid, key: `x:${o.dealId}:m${m}`, monthIndex: m, addOrder: true, dealId: o.dealId
      });
      // 最低契約の3ヶ月（解約していても請求は残す）。ただし契約スタート前に解約した受注は月額が始まっていないので、未入金の月は出さない
      const neverStarted = !!o.prodStage && o.prodStage !== 'started' && (!!o.cancelled_date || ((rec.phase === 'cancelled' || rec.phase === 'lost') && !aoAfterEnd(rec, o)));
      [1, 2, 3].forEach(m => { if (neverStarted && !o[`m${m}_paid_date`]) return; list.push(item(m, o[`m${m}_paid_date`])); });
      // 4ヶ月目以降: 入金済みの月は履歴として出す
      paidMonthsFrom(o, 4).forEach(m => list.push(item(m, o[`m${m}_paid_date`])));
      // 解約していなければ、3ヶ月目の入金後は毎月の次回請求を出す（1件目の「継続中」と同じ考え方）
      if (!o.cancelled_date && o.m3_paid_date) {
        nextMonthsOf(o, monthsSince(start), start).forEach(m => list.push(item(m, '')));
      } else if (!o.cancelled_date && !neverStarted && !aoWaitingStart(rec, o)) monthsPast3(o, start).forEach(m => list.push(item(m, '')));
    }
  });
  return list;
}
// 取引先が解約・失注になった後に、新しく取った追加受注か（前の解約に引きずられず、契約中として扱う）。
// afterEnd: 'new'=解約の後の契約 / 'old'=解約の前からの契約（解約日を直しても変わらないように、保存する時に印を付ける）。印が無ければ受注日で決める
export function aoAfterEnd(rec, o) {
  if (!rec || !o || (rec.phase !== 'cancelled' && rec.phase !== 'lost')) return false;
  if (o.afterEnd === 'new') return true;
  if (o.afterEnd === 'old') return false;
  const end = dayOr(rec.phase === 'cancelled' ? rec.cancel_date : rec.lost_date), d = dayOr(o.orderDate);
  return !!end && d > end;
}
// 保存する前に印をそろえる。base=保存する前の取引先。解約した時は今ある追加受注を「前から」、解約したままなら前の判定を保つ、契約に戻したら印を消す
export function keepAfterEnd(base, rec) {
  const ended = r => !!r && (r.phase === 'cancelled' || r.phase === 'lost'), list = addOrdersOf(rec);
  if (!list.length) return rec.addOrders;
  let changed = false;
  const out = list.map(o => {
    const x = { ...o };
    if (!ended(rec)) delete x.afterEnd;
    else {
      const b = addOrdersOf(base).find(y => y.dealId === o.dealId);
      if (!b) return o;   // 今足した受注の印は、登録する所で付ける
      const want = ended(base) ? aoAfterEnd(base, b) : false;
      delete x.afterEnd;
      if (aoAfterEnd(rec, x) !== want) x.afterEnd = want ? 'new' : 'old';
      else if (b.afterEnd) x.afterEnd = want ? 'new' : 'old';
    }
    if (x.afterEnd !== o.afterEnd) { changed = true; return x; }
    return o;
  });
  return changed ? out : rec.addOrders;
}
// 解約した取引先でも、今動いている契約（解約の後に取った受注）
export const liveAfterEnd = rec => addOrdersOf(rec).filter(o => !o.cancelled_date && aoAfterEnd(rec, o));
// ---- 解約の予定（月額の無い契約） ---- 買い切りは無いので、初期費用だけの契約にも終わりを決めておく。
// term = { from: 'ad'（配信開始から）|'start'（契約スタートから）, months } か { date }。取引先（1件目）か追加受注に持つ
export function termOf(rec, o) {
  const t = o && o.term && typeof o.term === 'object' ? o.term : null, date = t ? dayOr(t.date) : '';
  if (date) return { set: true, how: 'date', months: 0, end: date, wait: '' };
  const months = t && Number.isInteger(t.months) && t.months >= 1 && t.months <= 120 ? t.months : 0;
  if (!months) return { set: false, how: '', months: 0, end: '', wait: '' };
  const ad = t.from === 'ad', stage = o.prodStage || '';
  // 受注より前の配信日は、前の契約の物（再契約）なので数えない
  const adStart = dayOr(rec.ad_start), since = dayOr(o.orderDate), base = ad ? (adStart && since && adStart < since ? '' : adStart) : stage && stage !== 'started' ? '' : dayOr((o.prodStageDates && o.prodStageDates.started) || o.contract_start || o.orderDate);
  return { set: true, how: ad ? 'ad' : 'start', months, end: base ? adbCycleEnd(base, months) : '', wait: base ? '' : ad ? 'この契約の配信開始日' : '契約スタート', early: ad && !base && adStart ? `配信開始日（${adbMd(adStart)}）が受注日（${adbMd(since)}）より前` : '' };
}
const primaryMonthly = r => !!(PLAN_TYPES[r.planType] || PLAN_TYPES.none).hasMonthly && Number(r.monthly_amount) > 0;
// 今動いている契約のうち、月額の無い物（初期費用だけ）。o は取引先そのもの（1件目）か追加受注
export function onceContracts(rec) {
  if (!rec || recKind(rec) === 'lead') return [];
  const active = !!PHASE_MAP[rec.phase] && PHASE_MAP[rec.phase].group === 'active', out = [];
  if (active && !primaryMonthly(rec) && Number(rec.init_amount) > 0) out.push({ dealId: '', o: rec, term: termOf(rec, rec) });
  addOrdersOf(rec).forEach(o => { if (!o.cancelled_date && (active || aoAfterEnd(rec, o)) && !(Number(o.monthly_amount) > 0) && Number(o.init_amount) > 0) out.push({ dealId: o.dealId, o, term: termOf(rec, o) }); });
  return out;
}
// 動いている月額が1つも無い（初期費用だけで続いている）会社か
export function onceOnly(rec) {
  const active = !!PHASE_MAP[rec.phase] && PHASE_MAP[rec.phase].group === 'active';
  return onceContracts(rec).length > 0 && !(active && primaryMonthly(rec)) && !addOrdersOf(rec).some(o => !o.cancelled_date && (active || aoAfterEnd(rec, o)) && Number(o.monthly_amount) > 0);
}
// 解約の予定の見せ方: over=過ぎた / soon=30日以内 / ok / wait=数え始めがまだ / none=未入力
export function termView(t, today) {
  if (!t.set) return { k: 'none', t: '解約の予定 未入力' };
  if (t.early) return { k: 'none', t: `解約の予定が決まりません: ${t.early}` };
  if (!t.end) return { k: 'wait', t: `解約の予定 ${t.wait}から${t.months}か月（${t.wait}待ち）` };
  const [y, m, d] = t.end.split('-').map(Number), left = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(...today.split('-').map((v, i) => i === 1 ? v - 1 : +v))) / 864e5), day = `${y}/${m}/${d}`;
  return left < 0 ? { k: 'over', left, t: `解約の予定（${day}）を過ぎている` } : { k: left <= 30 ? 'soon' : 'ok', left, t: `解約の予定 ${day}${left <= 30 ? left ? `（あと${left}日）` : '（今日）' : ''}` };
}
// 追加受注の進み具合（1件目と同じ6段階。v37より前の追加受注は段階の記録が無いので、入金の様子から決める）
export function aoStageOf(rec, o) {
  if (!rec || !o || o.cancelled_date || ((rec.phase === 'cancelled' || rec.phase === 'lost') && !aoAfterEnd(rec, o))) return '';
  if (PROD_MANUAL.includes(o.prodStage)) return o.prodStage;
  const init = Number(o.init_amount) > 0, monthly = Number(o.monthly_amount) > 0;
  if (!o.prodStage) {
    if (paidMonthsFrom(o, 1).length || (monthly && !init) || (!monthly && init && initPaidDate(o)) || (monthly && o.m1_due && o.m1_due <= todayStr())) return 'started';
  }
  return init && !initPaidDate(o) ? 'order' : 'init_paid';
}
export function aoWaitingStart(rec, o) { return !!o && o.prodStage && o.prodStage !== 'started' && !!aoStageOf(rec, o) && aoStageOf(rec, o) !== 'started'; }
export function paymentsOf(rec) {
  const list = [];
  const plan = PLAN_TYPES[rec.planType] || PLAN_TYPES['none'];
  const start = rec.contract_start || rec.createdAt?.slice(0,10) || todayStr();

  // 分割で入金済みの回は、プランを変えても消さない（お金の記録）
  { const rows = initPayRows(rec, 'init', '', {}); list.push(...(plan.hasInit ? rows : rows.filter(p => p.split && p.isPaid))); }
  if (plan.hasMonthly && rec.monthly_amount > 0) {
    [1, 2, 3].forEach(m => {
      const dueField = `m${m}_due`;
      const paidField = `m${m}_paid_date`;
      const set = paydayDue(rec, m), waiting = waitingStart(rec) && !rec[paidField] && !set;
      const due = set ? set : waiting ? '' : (rec[dueField] || addMonths(start, m));
      list.push({
        kind: `${m}ヶ月目`,
        amount: Number(rec.monthly_amount) || 0,
        due,
        waitStart: waiting,
        paid: rec[paidField] || '',
        isPaid: !!rec[paidField],
        key: `m${m}`,
        monthIndex: m
      });
    });
    // 4ヶ月目以降: 入金済みの月は履歴として出す（売上に入る・取消できる）
    const extraPaid = Object.keys(rec).map(k => /^m(\d+)_paid_date$/.exec(k)).filter(m => m && Number(m[1]) >= 4 && rec[m[0]])
      .map(m => Number(m[1])).sort((a, b) => a - b);
    extraPaid.forEach(n => list.push({
      kind: `${n}ヶ月目`, amount: Number(rec.monthly_amount) || 0, due: paydayDue(rec, n) || rec[`m${n}_due`] || addMonths(start, n),
      paid: rec[`m${n}_paid_date`], isPaid: true, key: `m${n}`, monthIndex: n
    }));
    const nextRow = nextM => ({
        kind: `${nextM}ヶ月目`,
        amount: Number(rec.monthly_amount) || 0,
        due: paydayDue(rec, nextM) || addMonths(start, nextM),
        paid: '',
        isPaid: false,
        key: `m${nextM}`,
        monthIndex: nextM
    });
    // 3ヶ月目の入金が済んだら、解約を押すまで毎月の次回請求を出す（継続意思確認は不要）
    if (rec.phase === 'continuing' || (rec.m3_paid_date && rec.phase !== 'cancelled' && rec.phase !== 'lost')) {
      const startMonth = new Date(start);
      const today = new Date();
      const monthsElapsed = (today.getFullYear() - startMonth.getFullYear()) * 12 + (today.getMonth() - startMonth.getMonth());
      [...new Set([...nextMonthsOf(rec, monthsElapsed, start), ...monthsPast3(rec, start)])].sort((a, b) => a - b).forEach(nextM => list.push(nextRow(nextM)));
    } else if (!waitingStart(rec)) monthsPast3(rec, start).forEach(n => list.push(nextRow(n)));
  }
  // 解約・失注の案件は「これから払われる予定」ではないので未入金から外す（入金済みの履歴は残す）
  const primary = (rec.phase === 'cancelled' || rec.phase === 'lost') ? list.filter(p => p.isPaid) : list;
  // 追加受注は商談ごとに独立（取引先のフェーズに引きずられない）
  // 違約金・その他の請求は、解約した後も残す
  return primary.concat(addOrderPayments(rec), chargePayments(rec));
}
// SNS広告を契約しているか（最初の受注・追加受注のどちらでも）
export function hasSnsAd(r) {
  if (!r || recKind(r) === 'lead') return false;
  const g = PHASE_MAP[r.phase] && PHASE_MAP[r.phase].group;
  if (r.phase === 'lost') return liveAfterEnd(r).some(isSns);
  if (g !== 'active' && r.phase !== 'cancelled') return false;
  // 解約済みの追加受注は数えない（配信日を入れてあれば欄は残す）
  const names = [...splitNames(r.product), ...addOrdersOf(r).filter(o => !o.cancelled_date || r.ad_start).flatMap(o => splitNames(o.product))];
  return names.some(n => /SNS/i.test(String(n).normalize('NFKC')));
}
// 解約した取引先で、解約の後に取ったSNS広告の受注も無い
const isSns = o => splitNames(o.product).some(n => /SNS/i.test(String(n).normalize('NFKC')));
const snsClosed = r => (r.phase === 'cancelled' || r.phase === 'lost') && !liveAfterEnd(r).some(isSns);
// 広告配信の状態: 'before'（まだ）/ 'on'（配信中）/ 'off'（停止）/ ''（SNS広告なし）
export function adStateOf(r) {
  if (!hasSnsAd(r)) return '';
  // 解約して配信日も無い（配信せずに終わった）取引先に「配信まだ」を出し続けない
  if (snsClosed(r) && !r.ad_start) return '';
  const t = todayStr();
  // 解約の後に取ったSNS広告がある時、前の契約の配信日は新しい契約の物ではない: 止めた日が無ければ知らせ、止めてあれば「配信まだ」
  if (r.phase === 'cancelled' || r.phase === 'lost') {
    const since = liveAfterEnd(r).filter(isSns).map(o => dayOr(o.orderDate)).filter(Boolean).sort()[0];
    if (since && r.ad_start && r.ad_start < since) return r.ad_stop ? 'before' : 'nostop';
  }
  // 解約済みで停止日が入っていない時は「配信中」と出さない（止めた日を入れてもらう）
  if (!r.ad_stop && r.ad_start && (snsClosed(r) || (!splitNames(r.product).some(n => /SNS/i.test(String(n).normalize('NFKC'))) && !addOrdersOf(r).some(o => !o.cancelled_date && splitNames(o.product).some(n => /SNS/i.test(String(n).normalize('NFKC'))))))) return 'nostop';
  if (r.ad_stop && r.ad_stop <= t) return 'off';
  if (r.ad_start && r.ad_start <= t) return 'on';
  return 'before';
}
// ============== 配信管理（SNS広告の1か月ごとの配信・入金・解約・停止をまとめて見る） ==============
// 1か月 = 広告配信開始日(ad_start)から、翌月の同じ日の前日まで。月ごとの配信の記録は ad_run_<n> に置く
// （項目を月ごとに分けて、2人が別の月を同時に記録しても消し合わないようにする）。
export const ADB_CAP = 1500;   // 1か月に使う配信予算の上限（全社共通）
export const adbDim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function adbParse(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 2000 || y > 2090 || mo < 1 || mo > 12 || d < 1 || d > adbDim(y, mo)) return null;
  return { y, m: mo, d };
}
export const adbStr = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export function adbAddDays(s, n) { const p = adbParse(s); if (!p) return ''; const t = new Date(Date.UTC(p.y, p.m - 1, p.d + n)); return adbStr(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
export const adbMd = s => { const p = adbParse(s); return p ? `${p.m}/${p.d}` : ''; };
// n か月目の開始日（1か月目は開始日そのもの。その日が無い月は月末）
export function adbCycleStart(start, n) {
  const p = adbParse(start); if (!p || !(n >= 1)) return '';
  if (n === 1) return start;
  const mi = (p.m - 1) + (n - 1), y = p.y + Math.floor(mi / 12), m = (mi % 12) + 1;
  return adbStr(y, m, Math.min(p.d, adbDim(y, m)));
}
export const adbCycleEnd = (start, n) => adbAddDays(adbCycleStart(start, n + 1), -1);
// 今日が何か月目か。開始前は n=0
export function adbCycle(start, today) {
  const s = adbParse(start), t = adbParse(today);
  if (!s || !t) return null;
  if (today < start) return { n: 0, from: '', to: '', next: start };
  let n = (t.y - s.y) * 12 + (t.m - s.m) + 1;
  while (n > 1 && adbCycleStart(start, n) > today) n--;
  while (adbCycleStart(start, n + 1) <= today) n++;
  return { n, from: adbCycleStart(start, n), to: adbCycleEnd(start, n), next: adbCycleStart(start, n + 1) };
}
export function adbRunOf(r, n) {
  const v = r && r['ad_run_' + n];
  if (!v || typeof v !== 'object' || !adbParse(v.from) || !adbParse(v.to) || v.from > v.to || typeof v.budget !== 'number' || !Number.isInteger(v.budget) || v.budget < 0) return null;
  return { from: v.from, to: v.to, budget: v.budget, note: String(v.note || '').slice(0, 100) };
}
export function adbRunMonths(r) { return Object.keys(r || {}).map(k => /^ad_run_([1-9]\d{0,3})$/.exec(k)).filter(Boolean).map(m => +m[1]).filter(n => adbRunOf(r, n)).sort((a, b) => a - b); }
export function adbCheckRunDates(start, n, run) { const from = adbCycleStart(start, n), to = adbCycleEnd(start, n); return !from || run.from < from || run.to > to; }
export function adbCheckRun(start, n, run) {
  if (!Number.isInteger(n) || n < 1) return '月が正しくありません';
  if (!adbParse(run.from) || !adbParse(run.to)) return '配信開始と配信終了の日付を入れてください';
  if (run.from > run.to) return '配信終了が配信開始より前です';
  const from = adbCycleStart(start, n), to = adbCycleEnd(start, n);
  if (run.from < from || run.to > to) return `${n}か月目は ${fmtDate(from)}〜${fmtDate(to)} です。この中の日付にしてください`;
  if (!Number.isInteger(run.budget) || run.budget < 0) return '予算は円の整数で入れてください';
  if (run.budget > ADB_CAP) return `予算が1か月の上限 ¥${ADB_CAP.toLocaleString()} を超えています（¥${run.budget.toLocaleString()}）`;
  return '';
}
// 入金の様子（月費・初期費用）。期限を過ぎた未入金があれば先に出す
export function adbPayInfo(r, today) {
  let pays = [];
  try { pays = paymentsOf(r) || []; } catch { pays = []; }
  const S = v => String(v || '');
  // 期限当日はまだ「期限切れ」ではない（入金管理と同じ）
  const overdue = pays.filter(p => !p.isPaid && p.due && S(p.due) < today).sort((a, b) => S(a.due).localeCompare(S(b.due)));
  const paid = pays.filter(p => p.isPaid && p.paid).sort((a, b) => S(b.paid).localeCompare(S(a.paid)));
  const upcoming = pays.filter(p => !p.isPaid && p.due && S(p.due) >= today).sort((a, b) => S(a.due).localeCompare(S(b.due)));
  const plan = PLAN_TYPES[r.planType] || PLAN_TYPES.none;
  return { overdue, last: paid[0] || null, lastBase: paid.find(p => !p.split && !p.charge) || null, next: upcoming[0] || null, monthly: !!plan.hasMonthly && Number(r.monthly_amount) > 0 };
}
// 1社の今の状態をまとめる
export function adbInfo(r, today) {
  const st = adStateOf(r);                 // before / on / off / nostop
  const start = adbParse(r.ad_start) ? r.ad_start : '';
  const cy = start ? adbCycle(start, today) : null;
  const n = cy ? cy.n : 0;
  const run0 = n >= 1 ? adbRunOf(r, n) : null;
  const run = run0 && !adbCheckRunDates(start, n, run0) ? run0 : null;   // 期間から外れた記録は今月の分に数えない
  const cancelled = r.phase === 'cancelled' && snsClosed(r);
  // 初期費用だけの会社: SNS広告の契約の、解約の予定（2つ以上ある時は、急ぐ物から）
  const once = onceOnly(r), cs = once ? onceContracts(r) : [], sns = cs.filter(c => isSns(c.o)), RANK = { over: 0, soon: 1, none: 2, wait: 3, ok: 4 };
  const terms = (sns.length ? sns : cs).map(c => ({ term: c.term, tv: termView(c.term, today) })).sort((a, b) => RANK[a.tv.k] - RANK[b.tv.k] || (a.term.end || '9999').localeCompare(b.term.end || '9999'));
  const term = terms.length ? terms[0].term : null, tv = terms.length ? terms[0].tv : null;
  const adEnd = terms.length && terms.every(t => t.term.end) ? terms.map(t => t.term.end).sort().pop() : '';   // 配信を続けてよい最後の日
  const pay = adbPayInfo(r, today);
  const issues = [];
  if (r.ad_start && !start) issues.push('配信開始日の形が正しくない（顧客ページで直してください）');
  if (start && r.ad_stop && String(r.ad_stop) < start) issues.push('配信停止日が配信開始日より前になっている');
  if (st === 'nostop') issues.push(cancelled || r.phase === 'cancelled' ? '解約したのに配信停止日が入っていない' : 'SNS広告の受注が無くなったのに配信停止日が入っていない');
  if (pay.overdue.length) issues.push(`未入金 ${pay.overdue.length}件（期限 ${adbMd(pay.overdue[0].due)}）`);
  // 継続中は次の1件しか請求に出ないので、最後の月費の入金から日が空いていたら知らせる
  if (pay.monthly && !cancelled && st === 'on' && pay.lastBase && String(pay.lastBase.paid) < adbAddDays(today, -40) && !pay.overdue.length && !(paydaysOf(r).length && pay.next)) issues.push(`最後の入金（${adbMd(pay.lastBase.paid)}）から1か月以上たっている`);
  if (tv && tv.k === 'over' && st !== 'off') issues.push(`${tv.t}。解約するか、予定を直してください`);
  if (st === 'on' && n >= 1 && !run && !run0 && !(adEnd && cy.from > adEnd)) issues.push(`${n}か月目の配信がまだ記録されていない`);
  if (run && run.budget > ADB_CAP) issues.push('上限超え');
  // 開始日を直した後などで、記録がその月の期間から外れていたら知らせる
  const outside = start ? adbRunMonths(r).filter(k => { const v = adbRunOf(r, k); return v.from < adbCycleStart(start, k) || v.to > adbCycleEnd(start, k); }) : [];
  if (outside.length) issues.push(`${outside.join('・')}か月目の記録が期間から外れている（配信開始日が変わった？）`);
  let group = 'on';
  if (once && st !== 'off' && !cancelled) group = 'once';   // 月額の無い会社は別枠
  else if (issues.length) group = 'todo';
  else if (st === 'before') group = 'wait';
  else if (st === 'off') group = 'stop';
  return { st, start, cy, n, run, cancelled, pay, issues, group, once, term, termView: tv, adEnd, used: run ? run.budget : 0 };
}
export const ADB_GROUPS = [
  ['todo', '⚠️ 対応が必要', '入金・配信の記録・停止日を確かめてください'],
  ['once', '🎁 初期費用だけ（月額なし）', '月額の無い契約です。解約の予定日まで配信します'],
  ['on', '● 配信中', ''],
  ['wait', '配信まだ', ''],
  ['stop', '停止・解約', ''],
];

// ============== 会社名のつき合わせ（会計ノートの手入力の名前 ⇔ CRMの取引先） ==============
const NAME_CORP = /株式会社|有限会社|合同会社|一般社団法人|\(株\)|\(有\)|\(同\)/g;
// 数字に挟まれた - と . は残す（Hair 1-2 と Hair 12 は別）
const nameSquash = s => s.replace(/(\d)[-.‐‑–—](?=\d)/g, '$1~').replace(/[\s・･‐‑–—_.,、。'’"“”&＆-]/g, '').toLowerCase();
export function nameParts(raw) {
  const t = String(raw == null ? '' : raw).normalize('NFKC').replace(NAME_CORP, '');
  const paren = []; const base = t.replace(/\(([^()]*)\)/g, (_, x) => { paren.push(nameSquash(x)); return ''; });
  return { full: nameSquash(t.replace(/[()]/g, '')), base: nameSquash(base), paren: paren.filter(Boolean).join('|') };
}
// かっこの中（店名など）が両方にあって違う時は別の会社
const parenClash = (a, b) => !!(a.paren && b.paren && a.paren !== b.paren);
// 一部だけ同じ（A店 と Bar A店）。数字の途中で切れる時（Hair 1 と Hair 12）は別の会社
function partInside(a, b) {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length < 3 || s === l) return false;
  for (let i = l.indexOf(s); i >= 0; i = l.indexOf(s, i + 1)) {
    const cut = (x, y) => /\d/.test(x || '') && /\d/.test(y || '');
    if (!cut(l[i - 1], s[0]) && !cut(s[s.length - 1], l[i + s.length])) return true;
  }
  return false;
}
// clients: [{id, name}] → 名前を渡すと { ids, exact }。一部だけの一致は、相手が1社に決まる時だけ返す
export function makeNameLinker(clients) {
  const cs = (clients || []).map(c => ({ id: c.id, k: nameParts(c.name) })).filter(c => c.k.full);
  const memo = new Map();
  return raw => {
    const key = String(raw == null ? '' : raw);
    if (memo.has(key)) return memo.get(key);
    const q = nameParts(key); let out = { ids: [], exact: false };
    if (q.full) {
      let hit = cs.filter(c => c.k.full === q.full);
      if (!hit.length && q.base) hit = cs.filter(c => c.k.base === q.base && !parenClash(c.k, q));
      // かっこ無しで店名を書いた時（◯◯整骨院 博多店）: CRMに別の店（天神店）しか無ければ当てない
      const otherShop = c => { const b = c.k.base; if (!c.k.paren || !b || !q.full.startsWith(b)) return false; const rest = q.full.slice(b.length); return /(店|院|支社|支店|営業所|校)$/.test(rest) && rest !== c.k.paren; };
      if (hit.length) out = { ids: hit.map(c => c.id), exact: true };
      else {
        const part = cs.filter(c => !otherShop(c) && !parenClash(c.k, q) && partInside(c.k.base || c.k.full, q.base || q.full));
        if (part.length === 1) out = { ids: [part[0].id], exact: false };
      }
    }
    memo.set(key, out); return out;
  };
}
const dayNo = s => { const p = adbParse(s); return p ? Date.UTC(p.y, p.m - 1, p.d) / 86400000 : NaN; };
// CRMの入金と、会計ノートに手で入れた入金の「たぶん同じ」を決める。
// 金額±10%（最低1000円）・日付±days日・同じ会社。1つの手入力は1つのCRM入金にだけ当てる。
// 当てられる組が一番多くなる組み合わせのうち、日付のずれ（次に金額の差）の合計が一番小さいものを選ぶ
export function matchPayments(pays, incomes, linkOf, days = 21) {
  const byRid = new Map();
  incomes.forEach((r, i) => {
    const d = dayNo(r.date), a = Number(r.amount); if (!Number.isFinite(d) || !Number.isFinite(a)) return;
    linkOf(r.company).ids.forEach(id => { if (!byRid.has(id)) byRid.set(id, []); byRid.get(id).push({ i, d, a }); });
  });
  const cand = pays.map(p => {
    const d = dayNo(p.paid), tol = Math.max(p.amount * 0.1, 1000);
    return (byRid.get(p.rid) || []).filter(x => Math.abs(x.a - p.amount) <= tol && Math.abs(x.d - d) <= days).map(x => ({ i: x.i, w: Math.abs(x.d - d) * 1e9 + Math.abs(x.a - p.amount) }));
  });
  // つながりのある固まりごとに、一番安い増加路を1本ずつ足す
  const par = pays.map((_, i) => i), find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; }, first = new Map(), groups = new Map();
  cand.forEach((xs, p) => xs.forEach(x => { if (first.has(x.i)) par[find(p)] = find(first.get(x.i)); else first.set(x.i, p); }));
  cand.forEach((xs, p) => { if (!xs.length) return; const g = find(p); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p); });
  const own = new Map(), mine = new Map(), wOf = (p, i) => cand[p].find(x => x.i === i).w;
  for (const g of groups.values()) for (;;) {
    const dp = new Map(), di = new Map(), prev = new Map();
    g.forEach(p => { if (!mine.has(p)) dp.set(p, 0); });
    for (let ch = true; ch;) {
      ch = false;
      for (const p of g) {
        if (!dp.has(p)) continue;
        for (const x of cand[p]) {
          if (mine.get(p) === x.i) continue;
          const v = dp.get(p) + x.w; if (di.has(x.i) && v >= di.get(x.i)) continue;
          di.set(x.i, v); prev.set(x.i, p); ch = true;
          const q = own.get(x.i); if (q === undefined) continue;
          const v2 = v - wOf(q, x.i); if (!dp.has(q) || v2 < dp.get(q)) dp.set(q, v2);
        }
      }
    }
    let end = null; di.forEach((v, i) => { if (!own.has(i) && (end === null || v < di.get(end))) end = i; });
    if (end === null) break;
    for (let i = end; i !== undefined;) { const p = prev.get(i), old = mine.get(p); own.set(i, p); mine.set(p, i); i = old; }
  }
  const out = new Map(); mine.forEach((i, p) => out.set(pays[p].key, incomes[i])); return out;
}
// 会計ノートが読むCRMの取引先（契約中・解約・失注）。リードは読まない
export const CONTRACT_PHASES = PHASES.filter(p => p.group !== 'lead').map(p => p.key);
// 会計を開ける人（選んでいない間は管理者だけ）
export function acctEmailsOf(access) {
  const low = v => (Array.isArray(v) ? v : []).map(e => String(e || '').trim().toLowerCase()).filter(Boolean);
  if (!access) return [];
  const mem = low(access.memberEmails);
  return low('acctEmails' in access ? access.acctEmails : access.admins).filter(e => mem.includes(e));
}
// 会計ノートの広告費の記録として正しい形か
export const isAdRecord = x => !!x && x.type === 'expense' && typeof x.adClient === 'string' && !!x.adClient && typeof x.adMonth === 'string'
  && /^\d{4}-(0[1-9]|1[0-2])$/.test(x.adMonth) && typeof x.amount === 'number' && Number.isFinite(x.amount);
// 今の配信の様子（両方の画面で同じ言葉にする）: { t, cls } または null
export function adbStateChip(x, today) {
  if (x.cancelled) return { t: '解約', cls: 'bad' };
  if (x.st === 'off') return { t: '配信停止', cls: '' };
  if (!x.run) return null;
  if (today > x.run.to) return { t: '今月分は配信済み', cls: '' };
  return today >= x.run.from ? { t: `配信中（${adbMd(x.run.to)}まで）`, cls: 'on' } : { t: `${adbMd(x.run.from)}から配信`, cls: '' };
}
export const adbOverdueText = x => x.pay.overdue.length ? `未入金 ¥${x.pay.overdue.reduce((s, p) => s + (Number(p.amount) || 0), 0).toLocaleString('ja-JP')}（期限 ${adbMd(x.pay.overdue[0].due)}）` : '';

// ============== Stripeの入金を、どの会社のどの請求か見分ける ==============
// 取引先に stripe_links = { cus_…: { dealId } }（人が確かめて覚えた顧客ID）と pay_emails = [支払いに使うメアド] を持つ
export const STRIPE_START = '2026-12-31';   // これより前の入金は、もう会計ノートに入っている
export const normMail = v => String(v == null ? '' : v).normalize('NFKC').trim().toLowerCase();
export const payEmailsOf = r => (Array.isArray(r && r.pay_emails) ? r.pay_emails : []).map(normMail).filter(Boolean);
export const stripeLinksOf = r => { const x = r && r.stripe_links; return x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).filter(k => /^cus_[A-Za-z0-9]{4,60}$/.test(k) && x[k] && typeof x[k] === 'object').map(cus => ({ cus, dealId: typeof x[cus].dealId === 'string' ? x[cus].dealId : '' })) : []; };
// 請求の印（key）から契約（dealId。1件目は空）
export const payDealOf = key => { const m = /^x:(.+):(?:init(?:~[a-z0-9]+)?|m\d+)$/.exec(String(key)); return m ? m[1] : ''; };
const pairs2 = t => { const o = new Map(); for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); o.set(k, (o.get(k) || 0) + 1); } return o; };
export function nameAlike(x, y) {   // 0〜1。書き間違いを拾うため
  const p = nameParts(x).base || nameParts(x).full, q = nameParts(y).base || nameParts(y).full;
  if (!p || !q) return 0; if (p === q) return 1;
  if (p.length < 2 || q.length < 2) return 0;
  const m = pairs2(p), n = pairs2(q); let c = 0; m.forEach((v, k) => { c += Math.min(v, n.get(k) || 0); });
  return 2 * c / (p.length + q.length - 2);
}
// ch = { cus, email, biz, card } → [{ rid, dealId（分からない時は null）, known, why:[…] }]
export function stripeWho(ch, recs) {
  const list = (recs || []).filter(r => r && recKind(r) !== 'lead'), hit = [];
  if (ch.cus) list.forEach(r => stripeLinksOf(r).forEach(l => { if (l.cus === ch.cus) hit.push({ rid: r.id, dealId: l.dealId, known: true, score: 100, why: ['前に確かめたお客さん'] }); }));
  if (hit.length === 1) return hit;
  if (hit.length > 1) return hit.map(h => ({ ...h, known: false }));   // 2社に覚えてしまっている時は、人が選ぶ
  const by = new Map(), add = (rid, why, score) => { const c = by.get(rid) || { rid, dealId: null, known: false, score: 0, why: [] }; if (!c.why.includes(why)) { c.why.push(why); c.score += score; } by.set(rid, c); };
  const mail = normMail(ch.email), link = makeNameLinker(list.map(r => ({ id: r.id, name: r.name })));
  if (mail) list.forEach(r => { if (normMail(r.email) === mail || payEmailsOf(r).includes(mail)) add(r.id, 'メアドが一致', 50); });
  const names = (nm, same, alike) => {
    if (!nameParts(nm).full) return;
    const l = link(nm); l.ids.forEach(id => add(id, l.exact ? same : alike, l.exact ? 40 : 25));
    if (!l.exact) list.map(r => ({ id: r.id, s: nameAlike(nm, r.name) })).filter(x => x.s >= 0.4 && !l.ids.includes(x.id)).sort((x, y) => y.s - x.s).slice(0, 3).forEach(x => add(x.id, alike, 10 + x.s * 10));
  };
  names(ch.biz, '会社名が一致', '会社名が似ている'); names(ch.card, 'カードの名前が会社名と一致', 'カードの名前が会社名と似ている');
  const card = nameParts(ch.card).full; if (card) list.forEach(r => { if (nameParts(r.rep_name).full === card) add(r.id, '代表者の名前が一致', 30); });
  return [...by.values()].sort((x, y) => y.score - x.score).slice(0, 6);
}
// その会社の請求から、この入金に当てはまりそうな物を並べる。used = もう別のStripe入金につないだ請求の印
// → { opts: [{ id, keys, label, total, linked（CRMではもう入金済み）, diff（額が違う） }], pick（最初に選んでおく物。決められない時は空） }
export function stripeOptions(rec, ch, dealId, used) {
  const taken = used || new Set(), amt = Number(ch.amount) || 0, name = p => { const d = payDealOf(p.key), o = d && addOrdersOf(rec).find(x => x.dealId === d); return o && !String(p.kind).includes(addOrderLabel(o)) ? `${p.kind}（${addOrderLabel(o)}）` : p.kind; };
  const lim = p => p.due ? `（期限 ${adbMd(p.due)}）` : '';
  const all = paymentsOf(rec).filter(p => !taken.has(p.key) && (dealId == null || payDealOf(p.key) === dealId)), opts = [];
  const grp = p => payDealOf(p.key) + '|' + (/(?:^|:)m\d+$/.test(p.key) ? 'm' : p.key), day = s => dayNo(String(s).slice(0, 10));
  const near = all.filter(p => p.isPaid && p.amount === amt && Math.abs(day(p.paid) - day(ch.paidDate)) <= 7).sort((x, y) => Math.abs(day(x.paid) - day(ch.paidDate)) - Math.abs(day(y.paid) - day(ch.paidDate)));
  near.forEach(p => opts.push({ id: p.key, keys: [p.key], label: `${name(p)}（CRMはもう入金済み ${adbMd(String(p.paid).slice(0, 10))}）`, total: p.amount, linked: true, diff: false }));
  const open = all.filter(p => !p.isPaid).sort((x, y) => (payDealOf(x.key) < payDealOf(y.key) ? -1 : payDealOf(x.key) > payDealOf(y.key) ? 1 : (x.monthIndex || 0) - (y.monthIndex || 0) || String(x.due || '9999').localeCompare(String(y.due || '9999'))));
  const same = open.filter(p => p.amount === amt); same.forEach(p => opts.push({ id: p.key, keys: [p.key], label: name(p) + lim(p), total: p.amount, linked: false, diff: false }));
  // 何か月分かをまとめて払った時
  [{ d: '', o: rec }, ...addOrdersOf(rec).map(o => ({ d: o.dealId, o }))].filter(x => dealId == null || x.d === dealId).forEach(({ d, o }) => {
    const m = Number(o.monthly_amount) || 0, n = m > 0 ? amt / m : 0; if (!Number.isInteger(n) || n < 2 || n > 12) return;
    const pre = d ? `x:${d}:` : '', first = open.find(p => payDealOf(p.key) === d && /(?:^|:)m\d+$/.test(p.key)); if (!first) return;
    const ks = []; for (let k = Number(/m(\d+)$/.exec(first.key)[1]); ks.length < n && k < 600; k++) if (!o[`m${k}_paid_date`] && !taken.has(`${pre}m${k}`)) ks.push(k);
    opts.push({ id: ks.map(k => pre + 'm' + k).join('+'), keys: ks.map(k => pre + 'm' + k), label: `${ks[0]}〜${ks[ks.length - 1]}ヶ月目の${n}か月分${d ? `（${addOrderLabel(o)}）` : ''}`, total: amt, linked: false, diff: false, multi: true });
  });
  open.filter(p => p.amount !== amt).forEach(p => opts.push({ id: p.key, keys: [p.key], label: `${name(p)} ¥${p.amount.toLocaleString()}（額が違う）`, total: p.amount, linked: false, diff: true }));
  const linked = opts.filter(o => o.linked), multi = opts.filter(o => o.multi);
  let pick = '';
  // もう入金済みの月と、まだの月の両方に同じ額がある時は、どちらのお金か人が決める（新しい入金を消さない）
  if (linked.length) pick = linked.length === 1 && !same.length && !multi.length ? linked[0].id : '';
  else if (same.length) pick = new Set(same.map(grp)).size === 1 && !multi.length ? same[0].key : '';
  return { opts, pick, both: linked.length > 0 && (same.length > 0 || multi.length > 0) };
}
// 手取りを、請求ごとの額で分ける（合計は必ず手取りと同じ）
export function splitNet(net, amounts) {
  const sum = amounts.reduce((t, x) => t + x, 0); let left = net;
  return amounts.map((x, i) => { const v = i === amounts.length - 1 ? left : Math.round(net * x / (sum || 1)); left -= v; return v; });
}

// ============== 支払い方法 ============== 契約ごとに pay_way_init（初期費用）と pay_way_m（月額）を持つ。一覧は設定で足せる（crm_meta/payways）
export const PAY_WAYS_DEFAULT = [{ id: 'card', label: 'クレカ', auto: true }, { id: 'bank', label: '口座振込', auto: false }, { id: 'debit', label: '口座振替', auto: true }, { id: 'cash', label: '現金', auto: false }];
export const payWayKey = key => /(?:^|:)m\d+$/.test(String(key)) ? 'pay_way_m' : /(?:^|:)init(?:~[a-z0-9]+)?$/.test(String(key)) ? 'pay_way_init' : '';
// 請求（key）の契約に入っている支払い方法のid
export function payWayOf(rec, key) {
  const f = payWayKey(key); if (!f) return '';
  const d = payDealOf(key), o = d ? addOrdersOf(rec).find(x => x.dealId === d) : rec, v = o ? o[f] : '';
  return typeof v === 'string' ? v : '';
}
// 月額が毎月何日か。次の未入金の月から決める → { next: 次の期限, day: '28日'|'末日'|''（その月だけずらした時は空）, amount }
export function payDayInfo(rec, dealId) {
  const o = dealId ? addOrdersOf(rec).find(x => x.dealId === dealId) : rec; if (!o) return null;
  const p = paymentsOf(rec).filter(x => !x.isPaid && x.due && payDealOf(x.key) === (dealId || '') && /(?:^|:)m\d+$/.test(x.key)).sort((x, y) => x.due < y.due ? -1 : 1)[0]; if (!p) return null;
  const q = adbParse(p.due); if (!q) return null;
  const k = p.monthIndex, ds = paydaysOf(o), own = ds.find(x => x.m === k), base = ds.filter(x => !x.once && x.m <= k).pop(), start = String(o.contract_start || rec.contract_start || '').slice(0, 10);
  // 「毎月◯日」と言えるのは、この先も同じ日になる時だけ（月ごとに違う日になる契約は「次は」だけ見せる）
  let day = '';
  if (!(own && own.once) && !ds.some(x => x.m > k)) {
    const b = base && adbParse(base.date), eom = x => x.d === adbDim(x.y, x.m);
    if (b) day = base.eom || b.d === 31 ? '末日' : `${b.d}日`;
    else {
      const next = [1, 2].map(n => adbParse(paydayDue(o, k + n) || (k + n <= 3 && o[`m${k + n}_due`]) || addMonths(start, k + n)));
      if (next.every(x => x && x.d === q.d)) day = `${q.d}日`; else if (next.every(x => x && eom(x)) && eom(q)) day = '末日';
    }
  }
  return { next: p.due, amount: p.amount, day };
}
