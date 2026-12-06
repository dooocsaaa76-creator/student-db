/* ================= 공통 ================= */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// 현재 학년도: 학년은 3월 1일에 바뀜 → 1·2월은 아직 전년도 학년도 (예: 2027년 2월 = 2026학년도)
const CUR_YEAR = (d => d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1)(new Date());
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const ymd = () => today().replace(/-/g,'');
const ko = (a,b) => String(a||'').localeCompare(String(b||''),'ko');

let S = { active:{}, withdrawn:{}, external:{cols:[], rows:[]}, leads:[], leadsMeta:null, leadEdits:{}, optOut:{}, logs:[], settings:{extPromote:true}, lastBackup:null, lastRoster:null };
let ME = null;   // 로그인한 사용자 이메일

/* ---------- 저장소 연동 ---------- */
function setStatus(t){ $('#saveState').textContent = t; }
function busy(msg){ $('#busyMsg').textContent = msg || ''; $('#busy').classList.toggle('on', !!msg); }
// 저장 작업 공통 처리: 진행 표시 + 오류 안내
async function run(msg, fn){
  busy(msg);
  try { const r = await fn(); setStatus('저장됨 ' + new Date().toLocaleTimeString('ko-KR')); return r; }
  catch(e){ console.error(e); alert('저장 중 오류가 발생했습니다. 새로고침 후 다시 시도해 주세요.\n\n' + (e.code || '') + ' ' + e.message); throw e; }
  finally { busy(''); }
}
function setStudents(list){
  S.active = {}; S.withdrawn = {};
  list.forEach(r => { (r.status === 'withdrawn' ? S.withdrawn : S.active)[r.id] = r; });
}
async function loadAll(){
  busy('데이터 불러오는 중…');
  try {
    const d = await Store.loadAll();
    setStudents(d.students);
    S.logs = d.logs; S.optOut = d.optOut || {};
    if (extLoaded) setExternal(await Store.loadExternal());
    S.settings = Object.assign({extPromote:true}, d.meta.settings);
    S.lastRoster = d.meta.lastRoster || null; S.lastBackup = d.meta.lastBackup || null; S.schoolRegions = d.meta.schoolRegions || {}; S.samePairs = d.meta.samePairs || {};
    renderAll(); setStatus('최신 데이터 ' + new Date().toLocaleTimeString('ko-KR'));
  } catch(e){ console.error(e); alert('데이터를 불러오지 못했습니다.\n' + e.message); }
  finally { busy(''); }
}
async function refreshStudents(){ setStudents(await Store.loadStudents()); }
function log(type, file, summary){
  const e = {ts:Date.now(), at:new Date().toLocaleString('ko-KR'), by:ME||'', type, file, summary};
  S.logs.unshift(e);
  Store.addLog(e).catch(err => console.error('log', err));
}

/* ---------- 학년 ---------- */
// 레벨: 초1=1 … 초6=6, 중1=7 … 중3=9, 고1=10 … 고3=12, 13 이상 = 나이(레벨+7)세
function parseGrade(v){
  let s = String(v ?? '').replace(/\s/g,'');
  if (!s) return null;
  let m = s.match(/^(\d{1,2})(세|살)/);
  if (m) return +m[1] - 7;
  let pre = 0;
  if (s.startsWith('예비')) { pre = 1; s = s.slice(2); }
  m = s.match(/^(초등학교|초등|초)(\d)/);       if (m && +m[2]>=1 && +m[2]<=6) return +m[2] - pre;
  m = s.match(/^(중학교|중학|중등|중)(\d)/);     if (m && +m[2]>=1 && +m[2]<=3) return 6 + +m[2] - pre;
  m = s.match(/^(고등학교|고등|고교|고)(\d)/);   if (m && +m[2]>=1 && +m[2]<=3) return 9 + +m[2] - pre;
  m = s.match(/^(대학교|대학|대)(\d)/);          if (m && +m[2]>=1 && +m[2]<=6) return 12 + +m[2] - pre;
  m = s.match(/^(\d)수/);                        if (m) return 11 + +m[1];   // N수생: 재수(2수)=20세
  m = s.match(/^grade(\d{1,2})$/i);              if (m) return +m[1];
  return null;
}
function gradeLabel(lv){
  if (lv == null) return '';
  if (lv >= 1 && lv <= 6) return '초' + lv;
  if (lv >= 7 && lv <= 9) return '중' + (lv - 6);
  if (lv >= 10 && lv <= 12) return '고' + (lv - 9);
  return (lv + 7) + '세';
}
const nowLevel = (lv, yr, promote=true) => lv == null ? null : lv + (promote ? (CUR_YEAR - (yr || CUR_YEAR)) : 0);
const shortGrade = g => { const lv = parseGrade(g); return lv==null ? String(g||'') : gradeLabel(lv); };   // "초5 (grade 5)" → "초5"

/* ---------- 연락처 ---------- */
function fmtPhone(v){
  const s = String(v ?? '').trim(); if (!s) return '';
  let d = s.replace(/\D/g,'');
  if ((d.length === 10 || d.length === 9) && /^1[016789]/.test(d)) d = '0' + d;    // 엑셀에서 앞자리 0 빠진 경우
  if (/^01\d{9}$/.test(d)) return d.replace(/(\d{3})(\d{4})(\d{4})/,'$1-$2-$3');
  if (/^01\d{8}$/.test(d)) return d.replace(/(\d{3})(\d{3})(\d{4})/,'$1-$2-$3');
  if (/^02\d{8}$/.test(d)) return d.replace(/(\d{2})(\d{4})(\d{4})/,'$1-$2-$3');
  if (/^02\d{7}$/.test(d)) return d.replace(/(\d{2})(\d{3})(\d{4})/,'$1-$2-$3');
  if (/^0\d{10}$/.test(d)) return d.replace(/(\d{3})(\d{4})(\d{4})/,'$1-$2-$3');
  if (/^0\d{9}$/.test(d)) return d.replace(/(\d{3})(\d{3})(\d{4})/,'$1-$2-$3');
  return s;
}
const missingContact = r => !r.parentPhone || !r.studentPhone;
const teacherName = t => String(t||'').trim().replace(/^([^,\s]+)\s*,\s*([^,\s]+)$/, '$1$2');   // "최,준석" → "최준석"

/* ---------- 엑셀 읽기 ---------- */
const ALIAS = {
  id:['id','stdid','아이디','학생id','원생id','회원id','학번','학생번호','원생번호','고유번호'],
  name:['이름','stdname','학생명','성명','학생이름','원생명'],
  grade:['학년','현재학년','stdgradetype','gradetype'],
  school:['학교','학교명','재학학교','schlname','학교이름'],
  cls:['클래스','반','class','클래스명','반명','배치반'],
  clsStatus:['클래스상태'],
  teacher:['교사','담임','선생님','담당교사','담임교사','강사','담당강사'],
  parentPhone:['학부모연락처','부모연락처','보호자연락처','학부모전화','학부모번호','학부모휴대폰','학부모핸드폰','부모님연락처'],
  studentPhone:['학생연락처','학생전화','학생휴대폰','학생핸드폰','학생전화번호'],
  phone:['학부모연락처','stdguardian1tel','guardian1tel','보호자연락처','연락처','전화번호','휴대폰','핸드폰','전화','휴대전화','핸드폰번호','휴대폰번호','연락처1'],
  region:['지역','지역명','주소','거주지','거주지역','소재지','주소지','saddrroad','도로명주소','상세','상세주소'],
  sido:['saddrsi','시도','광역시도','시','주소1'],
  gu:['saddrgu','시군구','구','구군','주소2'],
  dong:['saddrdong','동','읍면동','법정동','주소3'],
  sphone:['stdhandphone','학생연락처','학생휴대폰','학생전화번호'],
  phone2:['stdguardian2tel','학부모연락처2','보호자연락처2'],
  status:['stdstatus','학생상태','상태'],
  memo:['메모','비고'],
};
const norm = s => String(s ?? '').replace(/[\s_\-()\[\]·.]/g,'').toLowerCase();
function mapCols(header, fields){
  const H = header.map(norm), map = {}, used = new Set();
  for (const f of fields) { const i = H.findIndex((h,k)=>!used.has(k) && ALIAS[f].includes(h)); if (i>=0){ map[f]=i; used.add(i);} }
  for (const f of fields) { if (map[f]!=null || f==='clsStatus') continue;
    const i = H.findIndex((h,k)=>!used.has(k) && h && ALIAS[f].some(a=>a.length>=2 && h.includes(a)));
    if (i>=0){ map[f]=i; used.add(i);} }
  return map;
}
async function readWorkbook(file){
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, {type:'array'});
  return wb.SheetNames.map(n => ({ name:n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], {header:1, defval:'', raw:false, blankrows:false}) }));
}
// 지정한 필드가 가장 많이 맞는 시트/헤더 행 찾기
function locateTable(sheets, fields, must){
  let best = null;
  for (const sh of sheets) for (let i=0; i<Math.min(20, sh.rows.length); i++) {
    const map = mapCols(sh.rows[i], fields), score = Object.keys(map).length;
    if (must.some(f => map[f]==null)) continue;
    if (!best || score > best.score) best = {sheet:sh, hi:i, map, score};
  }
  return best;
}
const cell = (row, i) => i==null ? '' : String(row[i] ?? '').trim();

/* ================= 파일 선택 ================= */
let pickMode = null;
function pick(mode){ pickMode = mode; const f = $('#filePick'); f.accept = mode==='restore' ? '.json' : '.xlsx,.xls,.csv'; f.value=''; f.click(); }
$('#filePick').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    if (pickMode==='restore') return await restore(file);
    if (typeof XLSX === 'undefined') return alert('엑셀 처리 모듈을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.');
    const sheets = await readWorkbook(file);
    if (pickMode==='roster') await rosterUpload(file.name, sheets);
    else if (pickMode==='contacts') await contactsUpload(file.name, sheets);
    else if (pickMode==='external') await externalUpload(file.name, sheets);
  } catch(err){ console.error(err); if (!err.code) alert('파일을 처리하는 중 오류가 발생했습니다.\n' + err.message); }
});

/* ================= 모달 ================= */
function modal(html){ $('#modal').innerHTML = html; $('#modalBg').classList.add('on'); }
function closeModal(){ $('#modalBg').classList.remove('on'); }
const nameList = (arr, f) => arr.length ? `<div class="namelist">${arr.map(f).join(', ')}</div>` : '';

/* ================= 재원생: 배치생 리스트 업로드 ================= */
let pending = null;
async function rosterUpload(fname, sheets){
  const t = locateTable(sheets, ['id','name','grade','school','cls','clsStatus','teacher','parentPhone','studentPhone','phone','memo'], ['id','name']);
  if (!t) return alert('ID 열과 이름 열을 찾을 수 없습니다.\n엑셀 첫 부분에 "ID", "이름" 제목 행이 있는지 확인해 주세요.');
  const {sheet, hi, map} = t, file = {};
  let nRows = 0;
  for (const row of sheet.rows.slice(hi+1)) {
    const id = cell(row, map.id), name = cell(row, map.name);
    if (!id || !name) continue;
    nRows++;
    const f = file[id] ||= { id, name, grade: cell(row,map.grade), school: cell(row,map.school), classes:[], teachers:[],
                             parentPhone: fmtPhone(cell(row,map.parentPhone) || cell(row,map.phone)), studentPhone: fmtPhone(cell(row,map.studentPhone)), memo: cell(row,map.memo) };
    // 한 학생이 여러 클래스 → 여러 행: 클래스·교사를 모음
    const c = cell(row,map.cls), st = cell(row,map.clsStatus), tc = teacherName(cell(row,map.teacher));
    if (c && !f.classes.some(x=>x.name===c)) f.classes.push({name:c, status: st && !/^active$/i.test(st) ? st : '', teacher: tc});
    if (tc && !f.teachers.includes(tc)) f.teachers.push(tc);
  }
  const ids = Object.keys(file);
  if (!ids.length) return alert('학생 데이터가 없습니다.');
  // 다른 사람이 그 사이 바꾼 내용이 있을 수 있으므로 최신 명단 기준으로 비교
  busy('최신 명단 확인 중…');
  try { await refreshStudents(); } finally { busy(''); }
  const isNew = ids.filter(id => !S.active[id] && !S.withdrawn[id]);
  const returned = ids.filter(id => !S.active[id] && S.withdrawn[id]);
  const kept = ids.filter(id => S.active[id]);
  const leaving = Object.keys(S.active).filter(id => !file[id]);
  const actCnt = Object.keys(S.active).length;
  const missingCols = ['grade','school','cls','teacher'].filter(f=>map[f]==null).map(f=>({grade:'학년',school:'학교',cls:'클래스',teacher:'교사'}[f]));
  pending = {fname, file};
  const s = r => esc(r.name) + `<span style="opacity:.6">(${esc(r.id)})</span>`;
  // 잘못된 파일(예: 지난 학기 수강 기록까지 들어간 명단) 경고
  const avgCls = ids.reduce((n, id) => n + file[id].classes.length, 0) / ids.length;
  const warns = [];
  if (actCnt && isNew.length >= 20 && isNew.length > actCnt * 0.2) warns.push(`신규 학생이 <b>${isNew.length}명</b>으로 많습니다 (지금 재원생의 ${Math.round(isNew.length / actCnt * 100)}%).`);
  if (returned.length >= 5) warns.push(`이미 퇴원한 학생 <b>${returned.length}명</b>이 다시 재원으로 돌아옵니다.`);
  if (avgCls > 3) warns.push(`학생 1명당 클래스가 평균 <b>${avgCls.toFixed(1)}개</b>입니다 (보통 1~2개). 지난 학기 수강 기록까지 들어간 명단일 수 있습니다.`);
  if (actCnt && ids.length > actCnt * 1.3) warns.push(`파일의 학생 수(<b>${ids.length}명</b>)가 지금 재원생(${actCnt}명)보다 크게 많습니다.`);
  if (actCnt && leaving.length > actCnt * 0.4) warns.push(`기존 재원생의 <b>${Math.round(leaving.length / actCnt * 100)}%</b>가 퇴원 처리됩니다.`);
  modal(`<h3>배치생 리스트 반영 확인</h3>
    <p class="muted">파일: ${esc(fname)} · 시트: ${esc(sheet.name)} · ${nRows}행 → 학생 <b>${ids.length}명</b> (여러 클래스 수강생은 한 명으로 합침)</p>
    ${missingCols.length ? `<div class="alert">인식하지 못한 열: ${missingCols.join(', ')} (해당 정보는 비어있게 됩니다)</div>` : ''}
    ${warns.length ? `<div class="alert danger-box"><b>⚠ 올바른 명단인지 확인해 주세요</b><ul>${warns.map(w => `<li>${w}</li>`).join('')}</ul>
      현재 수강 중인 클래스만 들어간 최신 배치생 리스트가 맞는지 확인한 뒤 반영하세요. 잘못 반영하면 퇴원생 명단이 틀어집니다.
      <label class="radio" style="margin-top:8px;display:flex"><input type="checkbox" id="rosterOk"> 내용을 확인했고, 이 파일로 반영합니다</label></div>` : ''}
    <details><summary>기존 재원생 정보 갱신: <b>${kept.length}명</b> (연락처·메모 유지)</summary></details>
    <details ${isNew.length && isNew.length<=80?'open':''}><summary>신규 등록: <b>${isNew.length}명</b></summary>${nameList(isNew.map(id=>file[id]), s)}</details>
    <details ${returned.length?'open':''}><summary>퇴원생 → 재원 복귀: <b>${returned.length}명</b> (기존 연락처 복원)</summary>${nameList(returned.map(id=>file[id]), s)}</details>
    <details ${leaving.length?'open':''}><summary>명단에 없어 퇴원생으로 이동: <b style="color:var(--warn)">${leaving.length}명</b></summary>${nameList(leaving.map(id=>S.active[id]), s)}</details>
    <div class="row" style="justify-content:flex-end;margin-top:16px">
      <button class="btn" onclick="closeModal()">취소</button>
      <button class="btn primary" id="rosterApply" onclick="applyRoster()" ${warns.length ? 'disabled' : ''}>반영하기</button>
    </div>`);
  // 경고가 있으면 '확인했습니다'를 체크해야 반영 가능
  if (warns.length) $('#rosterOk').onchange = e => { $('#rosterApply').disabled = !e.target.checked; };
}
async function applyRoster(){
  const {fname, file} = pending; const d = today();
  let nNew=0, nRet=0, nKept=0, nOut=0;
  const writes = [];
  for (const id in file) {
    const f = file[id], base = S.active[id] || S.withdrawn[id];
    if (S.active[id]) nKept++; else if (S.withdrawn[id]) nRet++; else nNew++;
    const data = { id, name:f.name, grade:shortGrade(f.grade), gLevel:parseGrade(f.grade), gYear:CUR_YEAR,
                   school:f.school, classes:f.classes, teachers:f.teachers, lastFile:fname, updatedAt:d, status:'active' };
    // 연락처·메모는 절대 덮어쓰지 않음 (merge 저장). 기존 값이 없을 때만 파일 값으로 채움
    if (!base) Object.assign(data, {firstSeen:d, parentPhone:f.parentPhone, studentPhone:f.studentPhone, memo:f.memo});
    else {
      if (!base.parentPhone && f.parentPhone) data.parentPhone = f.parentPhone;
      if (!base.studentPhone && f.studentPhone) data.studentPhone = f.studentPhone;
      if (!base.memo && f.memo) data.memo = f.memo;
    }
    const w = {id, data};
    if (S.withdrawn[id]) { w.del = ['withdrawnAt','withdrawGrade']; w.hist = `${d} 재원 복귀`; }
    writes.push(w);
  }
  for (const id of Object.keys(S.active)) {
    if (file[id]) continue;
    writes.push({ id, data:{status:'withdrawn', withdrawnAt:d, withdrawGrade:S.active[id].grade, updatedAt:d}, hist:`${d} 퇴원 (${fname})` });
    nOut++;
  }
  closeModal();
  await run(`저장 중… (${writes.length}명)`, async () => {
    await Store.writeStudents(writes);
    S.lastRoster = {fname, at:d};
    await Store.saveMeta({lastRoster:S.lastRoster});
    log('배치생 리스트', fname, `갱신 ${nKept} · 신규 ${nNew} · 복귀 ${nRet} · 퇴원 ${nOut}`);
    await refreshStudents();
  });
  pending = null; renderAll();
  alert(`반영 완료\n갱신 ${nKept}명 · 신규 ${nNew}명 · 복귀 ${nRet}명 · 퇴원 이동 ${nOut}명`);
  if (nNew) await findParentPhones(true);   // 신규 재원생은 학부모 연락처가 비어 있으므로 외부생 DB에서 바로 찾아봄
}

/* ================= 연락처 일괄 업로드 ================= */
async function contactsUpload(fname, sheets){
  const t = locateTable(sheets, ['id','name','parentPhone','studentPhone','phone','memo'], ['id']);
  if (!t) return alert('ID 열을 찾을 수 없습니다. "연락처 미입력 명단 내보내기"로 받은 파일 양식을 사용해 주세요.');
  const {sheet, hi, map} = t;
  if (map.parentPhone==null && map.studentPhone==null && map.phone==null) return alert('연락처 열(학부모 연락처 / 학생 연락처)을 찾을 수 없습니다.');
  let cnt=0; const notFound=[], writes=[];
  for (const row of sheet.rows.slice(hi+1)) {
    const id = cell(row,map.id); if (!id) continue;
    const rec = S.active[id] || S.withdrawn[id];
    if (!rec) { notFound.push(id); continue; }
    const vals = { parentPhone: fmtPhone(cell(row,map.parentPhone) || cell(row,map.phone)), studentPhone: fmtPhone(cell(row,map.studentPhone)), memo: cell(row,map.memo) };
    const data = {};
    for (const k in vals) if (vals[k] && vals[k] !== rec[k]) { data[k] = vals[k]; cnt++; }   // 빈 칸은 기존 값을 지우지 않음
    if (Object.keys(data).length) writes.push({id, data, rec});
  }
  if (writes.length) await run(`연락처 저장 중… (${writes.length}명)`, async () => {
    await Store.writeStudents(writes.map(w => ({id:w.id, data:{...w.data, updatedAt:today()}})));
    writes.forEach(w => Object.assign(w.rec, w.data));
    log('연락처 업로드', fname, `${writes.length}명 / ${cnt}건 반영` + (notFound.length?` · 미등록 ID ${notFound.length}건`:''));
  });
  renderAll();
  alert(`연락처 반영 완료: ${writes.length}명 (${cnt}건)` + (notFound.length ? `\n\n등록되지 않은 ID ${notFound.length}건은 건너뛰었습니다:\n${notFound.slice(0,30).join(', ')}${notFound.length>30?' …':''}` : ''));
}

/* ================= 재원생 학부모 연락처: 외부생 DB에서 찾기 ================= */
// 학부모 연락처가 빈 재원생을 외부생 DB(업로드분 + 설명회·입학고사 신청자)에서 찾음
//  · 이름·학년·학교가 모두 같고 번호가 하나 → '같은 학생' (미리 선택)
//  · 이름·학년만 같음(학교 다름 — 외부생 DB는 예전 초등학교로 남아 있는 경우 등) 또는 번호가 여러 개 → '확인 필요' (직접 선택)
let phoneCand = [];
async function findParentPhones(afterRoster){
  const targets = Object.values(S.active).filter(st => !st.parentPhone);
  if (!targets.length) { if (!afterRoster) alert('학부모 연락처가 비어 있는 재원생이 없습니다.'); return; }
  await ensureExternal(); if (!extLoaded) return;
  const leadRows = (S.leads || []).map(r => { const e = (S.leadEdits || {})[leadId(r)]; if (!e) return r;
    const x = {...r}; if (e.phone) x._ph = digits(e.phone); if (e.school) x['학교'] = e.school; if (e.grade) { x._lv = e._lv; x._yr = e._yr; } return x; });
  const byNL = new Map();
  for (const [rows, from] of [[S.external.rows, r => r._src || '외부생 DB'], [leadRows, r => '신청자' + (r['설명회'] ? ' · ' + r['설명회'] : '')]]) for (const r of rows) {
    const ph = rowPhone(r), lv = extLevel(r);
    if (!r['이름'] || !/^01\d{8,9}$/.test(ph) || lv == null) continue;
    const k = norm(r['이름']) + '|' + lv;
    if (!byNL.has(k)) byNL.set(k, []);
    byNL.get(k).push({ph, school: r['학교'] || '', from: from(r)});
  }
  phoneCand = [];
  for (const st of targets) {
    const lv = nowLevel(st.gLevel, st.gYear); if (lv == null) continue;
    const c = byNL.get(norm(st.name) + '|' + lv); if (!c) continue;
    const sk = schoolKey(st.school), same = sk ? c.filter(x => schoolKey(x.school) === sk) : [];
    const pool = same.length ? same : c, phones = uniq(pool.map(x => x.ph));
    phones.forEach(ph => { const xs = pool.filter(x => x.ph === ph);
      phoneCand.push({ st, ph, sameSchool: !!same.length, sure: !!same.length && phones.length === 1, schools: uniq(xs.map(x => x.school)), from: uniq(xs.map(x => x.from)) }); });
  }
  if (!phoneCand.length) { if (!afterRoster) alert(`학부모 연락처가 빈 재원생 ${targets.length}명 중 외부생 DB에서 이름·학년이 같은 학생을 찾지 못했습니다.`); return; }
  phoneCand.sort((a, b) => (b.sure - a.sure) || ko(a.st.name, b.st.name));
  const nSure = phoneCand.filter(p => p.sure).length, nCheck = uniq(phoneCand.filter(p => !p.sure).map(p => p.st.id)).length;
  const row = (p, i) => `<tr class="${p.sure ? '' : 'pf-check'}"><td><input type="checkbox" data-pf="${i}" data-sid="${esc(p.st.id)}" ${p.sure ? 'checked' : ''}></td>
    <td>${p.sure ? '<span class="tag">같은 학생</span>' : '<span class="tag warn">확인 필요</span>'}</td>
    <td><b>${esc(p.st.name)}</b> <span class="muted">${esc(p.st.id)}</span></td><td>${esc(p.st.grade)}</td><td>${esc(p.st.school)}</td>
    <td class="${p.sameSchool ? '' : 'pf-diff'}">${esc(p.schools.join(', ') || '(학교 없음)')}</td><td>${esc(fmtPhone(p.ph))}</td><td class="muted">${esc(p.from.join(', '))}</td></tr>`;
  modal(`<h3>외부생 DB에서 학부모 연락처 찾기</h3>
    <p class="muted">학부모 연락처가 빈 재원생 ${targets.length}명 중 외부생 DB에서 이름·학년이 같은 학생을 찾았습니다.<br>
    · <b>같은 학생</b> ${nSure}명: 이름·학년·학교가 모두 같아 미리 선택해 두었습니다.<br>
    · <b>확인 필요</b> ${nCheck}명: 이름·학년은 같지만 학교가 다르거나(예전 학교로 기록된 경우 등) 번호가 여러 개입니다. 맞는 번호만 체크해 주세요.<br>
    재원생 학교가 정확한 정보이며, 체크한 번호만 재원생의 학부모 연락처에 저장됩니다.</p>
    <div class="tablewrap" style="max-height:52vh"><table id="pfTable"><thead><tr><th></th><th>구분</th><th>재원생</th><th>학년</th><th>재원생 학교</th><th>외부생 DB 학교</th><th>학부모 연락처</th><th>출처</th></tr></thead>
    <tbody>${phoneCand.map(row).join('')}</tbody></table></div>
    <div class="row" style="justify-content:flex-end;margin-top:16px">
      <button class="btn" onclick="closeModal()">취소</button>
      <button class="btn primary" onclick="applyParentPhones()">선택한 연락처 저장</button>
    </div>`);
  // 한 학생에 번호 하나만 선택되도록
  $('#pfTable').addEventListener('change', e => { const c = e.target; if (!c.checked) return;
    document.querySelectorAll(`#pfTable input[data-sid="${CSS.escape(c.dataset.sid)}"]`).forEach(x => { if (x !== c) x.checked = false; }); });
}
async function applyParentPhones(){
  const picks = [...document.querySelectorAll('#pfTable input[data-pf]:checked')].map(c => phoneCand[+c.dataset.pf]);
  if (!picks.length) return alert('선택한 학생이 없습니다.');
  closeModal();
  await run(`연락처 저장 중… (${picks.length}명)`, async () => {
    await Store.writeStudents(picks.map(p => ({id: p.st.id, data: {parentPhone: fmtPhone(p.ph), updatedAt: today()}})));
    picks.forEach(p => { p.st.parentPhone = fmtPhone(p.ph); });
    log('학부모 연락처 찾기', '', `외부생 DB에서 ${picks.length}명 반영`);
  });
  extDirty = true; renderActive();
  alert(`학부모 연락처 ${picks.length}명 저장 완료`);
}

/* ================= 엑셀 내보내기 ================= */
const clsText = r => (r.classes||[]).map(c=>c.name + (c.status?` (${c.status})`:'')).join('\n');
const tchText = r => (r.teachers||[]).join(', ');
const tchLines = r => (r.classes||[]).length ? classTeachers(r).join('\n') : tchText(r);
function writeXlsx(aoa, sheetName, fname, widths){
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = (widths || aoa[0].map(()=>12)).map(w=>({wch:w}));
  ws['!autofilter'] = {ref: XLSX.utils.encode_range({s:{r:0,c:0}, e:{r:Math.max(aoa.length-1,0), c:aoa[0].length-1}})};
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, fname);
}
function exportMissing(kind){
  const W = kind==='withdrawn';
  const list = Object.values(W ? S.withdrawn : S.active).filter(missingContact).sort(byClass);
  if (!list.length) return alert('연락처가 비어 있는 학생이 없습니다.');
  const aoa = [['ID','이름','학년','학교','클래스','교사','학부모 연락처','학생 연락처']];
  list.forEach(r => aoa.push([r.id, r.name, W?curGradeOf(r):r.grade, r.school, clsText(r), tchText(r), r.parentPhone||'', r.studentPhone||'']));
  writeXlsx(aoa, '연락처입력', `${W?'퇴원생_':''}연락처입력_${ymd()}_${list.length}명.xlsx`, [11,9,7,16,34,14,16,16]);
}
function exportStudents(kind){
  const W = kind==='withdrawn';
  const list = W ? filteredWithdrawn() : filteredActive();
  if (!list.length) return alert('내보낼 학생이 없습니다.');
  const head = W ? ['ID','이름','현재 학년(자동)','퇴원 당시 학년','학교','지역','클래스','교사','학부모 연락처','학생 연락처','메모','퇴원 시기']
                 : ['ID','이름','학년','학교','지역','클래스','교사','학부모 연락처','학생 연락처','메모'];
  const aoa = [head];
  list.forEach(r => aoa.push(W
    ? [r.id, r.name, curGradeOf(r), r.withdrawGrade||r.grade, r.school, regionText(r), clsText(r), tchLines(r), r.parentPhone||'', r.studentPhone||'', r.memo||'', (r.withdrawnAt||'').slice(0,7)]
    : [r.id, r.name, r.grade, r.school, regionText(r), clsText(r), tchLines(r), r.parentPhone||'', r.studentPhone||'', r.memo||'']));
  writeXlsx(aoa, W?'퇴원생':'재원생', `${W?'퇴원생':'재원생'}_${ymd()}_${list.length}명.xlsx`,
    W ? [11,9,10,10,16,18,34,14,16,16,20,10] : [11,9,7,16,18,34,14,16,16,20]);
}

/* ================= 재원생 / 퇴원생 화면 ================= */
const firstCls = r => (r.classes && r.classes[0] && r.classes[0].name) || '';
const byClass = (a,b) => ko(firstCls(a), firstCls(b)) || ko(a.name, b.name);
const curGradeOf = r => { const lv = nowLevel(r.gLevel, r.gYear); return lv==null ? (r.grade||'') : gradeLabel(lv); };
const textHit = (r, q) => !q || [r.id,r.name,r.school,clsText(r),tchText(r),r.parentPhone,r.studentPhone,r.memo].some(v => String(v||'').toLowerCase().includes(q));
function fillSelect(el, label, values){
  const cur = el.value;
  el.innerHTML = `<option value="">${label} 전체</option>` + values.map(v=>`<option>${esc(v)}</option>`).join('');
  el.value = values.includes(cur) ? cur : '';
}
const uniq = arr => [...new Set(arr.filter(Boolean))];
const sortGrades = arr => arr.sort((a,b)=>(parseGrade(a)??99)-(parseGrade(b)??99) || ko(a,b));
const clsCell = r => `<td class="cls">${(r.classes||[]).map(c=>`<div class="${c.status?'hold':''}">${esc(c.name)}${c.status?` <span class="tag">${esc(c.status)}</span>`:''}</div>`).join('')}</td>`;
// 클래스별 교사: 저장된 담당 교사 → 없으면(이전 업로드분) 교사 수가 같으면 순서대로, 1명이면 모든 줄에 같은 교사
const classTeachers = r => { const cs = r.classes || [], ts = r.teachers || [];
  return cs.map((c, i) => c.teacher != null ? c.teacher : ts.length === cs.length ? ts[i] : ts.length === 1 ? ts[0] : (i === 0 ? ts.join(', ') : '')); };
const tchCell = r => { const cs = r.classes || [];
  if (!cs.length) return `<td>${esc(tchText(r))}</td>`;
  return `<td class="cls">${classTeachers(r).map((t, i) => `<div class="${cs[i].status ? 'hold' : ''}">${esc(t) || '&nbsp;'}</div>`).join('')}</td>`; };
const regionCell = (r, kind) => { const {g, guess} = studentRegion(r);
  return `<td><input class="region" list="regionList" data-k="${kind}" data-id="${esc(r.id)}" data-f="region" value="${esc(r.region||'')}" placeholder="${esc(g && guess ? g + ' (학교)' : '지역 입력')}"></td>`; };
function fillRegionList(top){
  const regs = uniq([...Object.values(S.schoolRegions || {}), ...SEOUL_GU.map(g => '서울 ' + g), ...GG_CITY.map(g => '경기 ' + g)]).sort(ko);
  const list = top ? [top, ...regs.filter(x => x !== top)] : regs;
  $('#regionList').innerHTML = list.map((x, i) => `<option value="${esc(x)}">${top && i === 0 ? '학교로 추정' : ''}</option>`).join('');
}
document.addEventListener('focusin', e => {
  const el = e.target;
  if (!el.classList || !el.classList.contains('region') || !el.dataset.k) return;
  const rec = S[el.dataset.k] && S[el.dataset.k][el.dataset.id];
  fillRegionList(rec ? studentRegion(rec).g : '');
});
const regionText = r => { const {g, guess} = studentRegion(r); return g ? g + (guess ? ' (학교 추정)' : '') : ''; };
const contactCells = (r, kind) => ['parentPhone','studentPhone'].map(f =>
  `<td class="${r[f]?'':'empty'}"><input data-k="${kind}" data-id="${esc(r.id)}" data-f="${f}" value="${esc(r[f]||'')}" placeholder="입력"></td>`).join('')
  + `<td><input class="memo" data-k="${kind}" data-id="${esc(r.id)}" data-f="memo" value="${esc(r.memo||'')}"></td>`;

function filteredActive(){
  const q=$('#aSearch').value.trim().toLowerCase(), c=$('#aClass').value, t=$('#aTeacher').value, g=$('#aGrade').value, m=$('#aMissing').checked;
  return aSortRows(Object.values(S.active).filter(r => textHit(r,q) && (!c||(r.classes||[]).some(x=>x.name===c)) && (!t||(r.teachers||[]).includes(t)) && (!g||r.grade===g) && (!m||!r.parentPhone)));
}
// 재원생 정렬: 처음엔 클래스 → 이름. 이름·학년·학교 제목 클릭: 오름차순 → 내림차순 → 원래 순서
let aSort = null;
function aSortRows(list){
  if (!aSort) return list.sort(byClass);
  const {col, dir} = aSort;
  const key = col === '학년' ? (r => parseGrade(r.grade) ?? 99) : col === '학교' ? (r => r.school || '\uffff') : (r => r.name || '');
  return list.sort((a, b) => { const x = key(a), y = key(b); const d = typeof x === 'number' ? x - y : ko(x, y); return (d || ko(a.name, b.name)) * dir; });
}
function renderActive(){
  const all = Object.values(S.active);
  const mp = all.filter(r=>!r.parentPhone).length, ms = all.filter(r=>!r.studentPhone).length;
  $('#activeStats').innerHTML = `<div class="stat"><b>${all.length}</b>명 재원</div>
    <div class="stat ${mp?'warn':''}"><b>${mp}</b>명 학부모 연락처 미입력</div>
    <div class="stat ${ms?'warn':''}"><b>${ms}</b>명 학생 연락처 미입력</div>
    <div class="stat">최근 업로드: ${S.lastRoster ? esc(S.lastRoster.fname)+' ('+S.lastRoster.at+')' : '없음'}</div>`;
  fillSelect($('#aClass'),'클래스', uniq(all.flatMap(r=>(r.classes||[]).map(c=>c.name))).sort(ko));
  fillSelect($('#aTeacher'),'교사', uniq(all.flatMap(r=>r.teachers||[])).sort(ko));
  fillSelect($('#aGrade'),'학년', sortGrades(uniq(all.map(r=>r.grade))));
  const list = filteredActive();
  $('#aCount').textContent = `${list.length}명 표시`;
  fillRegionList();
  const ah = c => `<th class="sortable" data-asort="${c}" title="클릭해서 정렬">${c}${aSort && aSort.col === c ? (aSort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  $('#aTable').innerHTML = `<thead><tr><th>ID</th>${ah('이름')}${ah('학년')}${ah('학교')}<th>지역</th><th>클래스</th><th>교사</th><th>학부모 연락처</th><th>학생 연락처</th><th>메모</th></tr></thead><tbody>`
    + (list.length ? list.map(r=>`<tr><td>${esc(r.id)}</td><td><b>${esc(r.name)}</b>${optBadge(r)}</td><td>${esc(r.grade)}</td><td>${esc(r.school)}</td>${regionCell(r,'active')}${clsCell(r)}${tchCell(r)}${contactCells(r,'active')}</tr>`).join('')
       : `<tr><td colspan="10" class="muted" style="text-align:center;padding:30px">${all.length?'조건에 맞는 학생이 없습니다.':'"배치생 리스트 업로드" 버튼으로 엑셀 파일을 올려주세요.'}</td></tr>`) + '</tbody>';
}
function filteredWithdrawn(){
  const q=$('#wSearch').value.trim().toLowerCase(), g=$('#wGrade').value, y=$('#wYear').value, m=$('#wMissing').checked, noOpt=$('#wNoOpt').checked;
  return Object.values(S.withdrawn).filter(r => textHit(r,q) && (!g||curGradeOf(r)===g) && (!y||(r.withdrawnAt||'').startsWith(y)) && (!m||missingContact(r)) && !(noOpt && optBadge(r)))
    .sort((a,b)=>ko(b.withdrawnAt, a.withdrawnAt) || ko(a.name, b.name));
}
function renderWithdrawn(){
  const all = Object.values(S.withdrawn);
  const mp = all.filter(r=>!r.parentPhone).length;
  $('#wInfo').innerHTML = `현재 <b>${CUR_YEAR}학년도</b> · '현재 학년'은 마지막으로 확인된 학년에서 매년 <b>3월 1일</b>에 자동으로 올라갑니다. 고3 다음부터는 나이(20세, 21세 …)로 표시됩니다.`;
  $('#wStats').innerHTML = `<div class="stat"><b>${all.length}</b>명 누적 퇴원생</div><div class="stat ${mp?'warn':''}"><b>${mp}</b>명 학부모 연락처 미입력</div>`;
  fillSelect($('#wGrade'),'현재 학년', sortGrades(uniq(all.map(curGradeOf))));
  fillSelect($('#wYear'),'퇴원 연도', uniq(all.map(r=>(r.withdrawnAt||'').slice(0,4))).sort().reverse());
  const list = filteredWithdrawn();
  $('#wCount').textContent = `${list.length}명 표시`;
  $('#wTable').innerHTML = `<thead><tr><th>ID</th><th>이름</th><th>현재 학년</th><th>퇴원 당시</th><th>학교</th><th>지역</th><th>클래스</th><th>교사</th><th>학부모 연락처</th><th>학생 연락처</th><th>메모</th><th title="명단에서 빠진 배치생 리스트를 올린 달">퇴원 시기</th><th></th></tr></thead><tbody>`
    + (list.length ? list.map(r=>{ const cg = curGradeOf(r), auto = r.gLevel!=null && cg !== (r.withdrawGrade||r.grade);
      return `<tr><td>${esc(r.id)}</td><td><b>${esc(r.name)}</b>${optBadge(r)}</td><td><span class="grade-now ${r.gLevel==null?'none':''}" title="${r.gLevel==null?'학년 표기를 인식하지 못해 자동 진급되지 않습니다':''}">${esc(cg)}</span></td><td class="muted">${esc(r.withdrawGrade||r.grade)}</td><td>${esc(r.school)}${schoolMismatch(r.school, nowLevel(r.gLevel, r.gYear)) ? ' <span class="tag warn-tag" title="퇴원 당시 학교입니다. 지금 학년과 학교급이 달라 진학한 학교 확인이 필요합니다. [수정]으로 고칠 수 있습니다">학교 확인</span>' : ''}</td>${regionCell(r,'withdrawn')}${clsCell(r)}${tchCell(r)}${contactCells(r,'withdrawn')}<td>${esc((r.withdrawnAt||'').slice(0,7))}</td><td><button class="btn sm" data-wedit="${esc(r.id)}">수정</button> <button class="btn sm danger" data-del="${esc(r.id)}">삭제</button></td></tr>`; }).join('')
       : `<tr><td colspan="13" class="muted" style="text-align:center;padding:30px">퇴원생이 없습니다. 새 배치생 리스트를 올렸을 때 명단에서 빠진 학생이 이곳으로 이동합니다.</td></tr>`) + '</tbody>';
}
$('#aTable').addEventListener('click', e => {
  const th = e.target.closest('th[data-asort]'); if (!th) return;
  const c = th.dataset.asort;
  aSort = !aSort || aSort.col !== c ? {col: c, dir: 1} : aSort.dir > 0 ? {col: c, dir: -1} : null;
  renderActive();
});
$('#wTable').addEventListener('click', async e => {
  if (e.target.dataset && e.target.dataset.wedit) return openWithdrawnEdit(e.target.dataset.wedit);
  const id = e.target.dataset && e.target.dataset.del; if (!id) return;
  const r = S.withdrawn[id]; if (!r) return;
  if (!confirm(`퇴원생 '${r.name}(${id})'을(를) DB에서 완전히 삭제할까요?\n연락처 정보도 함께 삭제되며 되돌릴 수 없습니다.`)) return;
  await run('삭제 중…', () => Store.deleteStudent(id));
  delete S.withdrawn[id]; log('퇴원생 삭제', '', `${r.name}(${id})`); renderWithdrawn();
});
function openWithdrawnEdit(id){
  const r = S.withdrawn[id]; if (!r) return;
  const g0 = curGradeOf(r);
  modal(`<h3>퇴원생 정보 수정</h3>
    <p class="muted">ID ${esc(id)} · 퇴원 시기 ${esc((r.withdrawnAt||'').slice(0,7))} · 퇴원 당시 ${esc(r.withdrawGrade||'')}</p>
    <div class="efgrid">
      <label class="ef"><span>이름</span><input id="wfName" value="${esc(r.name)}"></label>
      <label class="ef"><span>학교</span><input id="wfSchool" value="${esc(r.school||'')}"></label>
      <label class="ef"><span>현재 학년</span><input id="wfGrade" value="${esc(g0)}" placeholder="예) 중2, 20세"></label>
    </div>
    <p class="muted">현재 학년을 고치면 이번 학년도 기준으로 저장되고, 3월 1일이 지나면 다시 자동으로 올라갑니다. 연락처·메모는 표에서 바로 고치면 됩니다.</p>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeModal()">취소</button><button class="btn primary" id="wfSave">저장</button></div>`);
  $('#wfSave').onclick = async () => {
    const name = $('#wfName').value.trim(), school = $('#wfSchool').value.trim(), gv = $('#wfGrade').value.trim();
    if (!name) return alert('이름은 비울 수 없습니다.');
    const g = readGradeInput(gv, g0); if (!g) return;
    const patch = {name, school, updatedAt: today()};
    if (!g.same) Object.assign(patch, g.text ? {grade:g.text, gLevel:g.lv, gYear:CUR_YEAR} : {grade:'', gLevel:null, gYear:CUR_YEAR});
    await run('저장 중…', () => Store.updateStudent(id, patch));
    Object.assign(r, patch); log('퇴원생 수정', '', `${name}(${id})`); closeModal(); renderWithdrawn();
  };
}

// 표 안에서 직접 입력 → 해당 학생 문서의 그 칸만 저장
document.addEventListener('change', async e => {
  const el = e.target; if (!el.dataset || !el.dataset.f || !el.dataset.k) return;
  const rec = S[el.dataset.k][el.dataset.id]; if (!rec) return;
  const f = el.dataset.f, old = rec[f] || '';
  const v = f==='memo' ? el.value.trim() : f==='region' ? (el.value.trim() ? parseRegion(el.value) : '') : fmtPhone(el.value);
  if (f==='region' && el.value.trim() && !v) { alert('지역을 인식할 수 없습니다. 예) 서울 서초구, 서초구, 경기 과천시'); el.value = old; return; }
  if (v === old) { el.value = old; return; }
  if (!v && old && !confirm(`${rec.name} 학생의 ${f==='memo'?'메모':f==='region'?'지역':'연락처'}를 지울까요?`)) { el.value = old; return; }
  el.value = v; setStatus('저장 중…');
  try {
    await Store.updateStudent(rec.id, {[f]: v, updatedAt: today()});
    rec[f] = v; el.parentElement.classList.toggle('empty', f!=='memo' && f!=='region' && !v);
    if (f !== 'memo') extDirty = true;   // 연락처·지역이 바뀌면 외부생 DB 탭을 열 때 재원생 제외·퇴원생 정보를 다시 계산
    setStatus('저장됨 ' + new Date().toLocaleTimeString('ko-KR'));
    (el.dataset.k==='active' ? renderActiveStatsOnly : renderWithdrawnStatsOnly)();
  } catch(err){ el.value = old; setStatus('⚠ 저장 실패'); alert('저장하지 못했습니다: ' + err.message); }
});
function renderActiveStatsOnly(){ const all=Object.values(S.active), st=$('#activeStats').children, a=all.filter(r=>!r.parentPhone).length, b=all.filter(r=>!r.studentPhone).length;
  st[1].innerHTML=`<b>${a}</b>명 학부모 연락처 미입력`; st[1].classList.toggle('warn',!!a); st[2].innerHTML=`<b>${b}</b>명 학생 연락처 미입력`; st[2].classList.toggle('warn',!!b); }
function renderWithdrawnStatsOnly(){ const all=Object.values(S.withdrawn), a=all.filter(r=>!r.parentPhone).length, el=$('#wStats').children[1]; el.innerHTML=`<b>${a}</b>명 학부모 연락처 미입력`; el.classList.toggle('warn',!!a); }
['#aSearch','#aClass','#aTeacher','#aGrade','#aMissing'].forEach(s=>$(s).addEventListener(s==='#aSearch'?'input':'change', e=>{ e.stopPropagation(); renderActive(); }));
['#wSearch','#wGrade','#wYear','#wMissing','#wNoOpt'].forEach(s=>$(s).addEventListener(s==='#wSearch'?'input':'change', e=>{ e.stopPropagation(); renderWithdrawn(); }));

/* ================= 외부생 DB ================= */
const SIDO = {'서울특별시':'서울','서울시':'서울','서울':'서울','부산광역시':'부산','부산':'부산','대구광역시':'대구','대구':'대구','인천광역시':'인천','인천':'인천','광주광역시':'광주','광주':'광주','대전광역시':'대전','대전':'대전','울산광역시':'울산','울산':'울산','세종특별자치시':'세종','세종시':'세종','세종':'세종','경기도':'경기','경기':'경기','강원도':'강원','강원특별자치도':'강원','강원':'강원','충청북도':'충북','충북':'충북','충청남도':'충남','충남':'충남','전라북도':'전북','전북특별자치도':'전북','전북':'전북','전라남도':'전남','전남':'전남','경상북도':'경북','경북':'경북','경상남도':'경남','경남':'경남','제주특별자치도':'제주','제주도':'제주','제주':'제주'};
// 구 이름만 있을 때 시도를 붙이기 위한 목록 (서울 25개 구, 경기 시·군)
const SEOUL_GU = ['종로구','중구','용산구','성동구','광진구','동대문구','중랑구','성북구','강북구','도봉구','노원구','은평구','서대문구','마포구','양천구','강서구','구로구','금천구','영등포구','동작구','관악구','서초구','강남구','송파구','강동구'];
const GG_CITY = ['수원시','성남시','의정부시','안양시','부천시','광명시','평택시','동두천시','안산시','고양시','과천시','구리시','남양주시','오산시','시흥시','군포시','의왕시','하남시','용인시','파주시','이천시','안성시','김포시','화성시','광주시','양주시','포천시','여주시','연천군','가평군','양평군'];
// '서울특별시 서초구 …' / '서울 서초구' / '서초구' → '서울 서초구'. 시군구까지 알 수 없으면 '' (지역 미입력)
function parseRegion(v){
  const t = String(v ?? '').trim().split(/[\s,]+/).filter(Boolean);
  if (!t.length) return '';
  const sido = SIDO[t[0]];
  if (sido === '세종') return '세종';
  if (sido) return t[1] && /(시|군|구)$/.test(t[1]) ? sido + ' ' + t[1] : '';
  if (SEOUL_GU.includes(t[0])) return '서울 ' + t[0];
  if (GG_CITY.includes(t[0])) return '경기 ' + t[0];
  return '';
}
// 권역 빠른 선택 (MG 권역표 기준). 수원시·안양시는 시 전체
const REGION_PRESETS = {
  '대치': ['서울 강남구','서울 강동구','서울 광진구','서울 성동구','서울 송파구'],
  '서초': ['서울 서초구','서울 용산구'],
  '관악': ['경기 과천시','서울 관악구','서울 동작구'],
  '목동': ['서울 강서구','경기 광명시','서울 구로구','서울 금천구','서울 양천구','서울 영등포구'],
  '평촌': ['경기 군포시','경기 수원시','경기 안양시','경기 의왕시'],
  '마포': ['서울 마포구','서울 서대문구','서울 은평구'],
};
// 업로드 파일의 열을 표준 열 이름으로 통일 (영문 std_* / 한글 헤더 모두 같은 열로 모임)
const EXT_FIELDS = ['id','name','school','grade','phone','status','sido','gu','dong','region','sphone','phone2'];
const EXT_CANON = {id:'ID', name:'이름', school:'학교', grade:'학년', phone:'학부모 연락처', status:'상태', sido:'시도', gu:'시군구', dong:'동', region:'주소', sphone:'학생 연락처', phone2:'학부모 연락처2'};
const EXT_ORDER = Object.values(EXT_CANON);
const PHONE_COLS = ['학부모 연락처','연락처','전화번호','휴대폰','핸드폰'];
const digits = v => { let d = String(v ?? '').replace(/\D/g,''); if ((d.length===10||d.length===9) && /^1[016789]/.test(d)) d = '0'+d; return d; };
const rowPhone = r => r._ph || digits(PHONE_COLS.map(c=>r[c]).find(Boolean));

const extLevel = r => nowLevel(r._lv, r._yr, S.settings.extPromote);
const extGradeKey = r => { const lv = extLevel(r); return lv==null ? '미분류' : gradeLabel(lv); };
// 지역 초기 설정: '선택한 지역만' 모드로 아래 지역만 선택 (새로 들어온 지역은 선택되지 않으므로 자동으로 빠짐)
const DEFAULT_REGION_MODE = 'include';
const KEEP_REGIONS = ['서울 서초구','서울 강남구','서울 동작구','서울 용산구','서울 관악구','경기 과천시','__none'];
let gradeOff = new Set(), regionSel = new Set();
let regionIsDefault = true;   // 사용자가 지역 선택을 바꾸기 전까지는 데이터가 바뀔 때마다 기본값을 다시 적용
const defaultRegionSel = () => new Set(KEEP_REGIONS);
function resetRegions(){
  regionIsDefault = true;
  regionSel = defaultRegionSel();
  document.querySelector(`input[name=rMode][value=${DEFAULT_REGION_MODE}]`).checked = true;
  renderExternal();
}
const rMode = () => document.querySelector('input[name=rMode]:checked').value;

// 업로드한 외부생 DB + 구글시트 설명회 신청자(leads) 합치기
//  · 업로드 DB에 이미 있는 학생(이름+연락처)은 그 행에 '설명회'·'신청일'만 붙임
//  · 여러 설명회에 신청한 사람은 1건으로 합치고 설명회 이름을 모아서 표시 (가장 최근 신청 기준)
let EXT_ALL = [], extView = [];
const LEAD_COLS = ['이름','학교','학년','학부모 연락처','신청일','설명회'];
// 표·다운로드에서 쓰지 않는 열 (업로드할 때도 가져오지 않음)
const DROP_COLS = new Set(['상태','brch_schl_type','brch_name']);
function setExternal(d){ S.external = {cols:d.cols||[], rows:d.rows||[]};
  // 저장된 지역도 불러올 때 다시 계산 (이전 규칙으로 저장된 '강남구', '이번' 같은 값 보정). 지역을 직접 지정한 행(시도/시군구 칸)은 그대로 반영됨
  S.external.rows.forEach(r => { r._region = regionOf(r); delete r._rg; }); S.leads = d.leads||[]; S.leadsMeta = d.leadsMeta||null; S.leadEdits = d.leadEdits||{}; rebuildExt(); }
// 신청자 보정값 id는 구글시트 원래 연락처 기준 (웹에서 연락처를 고쳐도 같은 사람으로 찾을 수 있게)
const leadId = r => 'L_' + norm(r['이름']) + '_' + (r._origPh || r._ph || rowPhone(r));
function rebuildExt(){
  extDirty = false;
  const merged = {};
  // 웹에서 고친 연락처를 먼저 적용 → 고친 번호 기준으로 중복·기존 DB를 판단
  const leadsIn = (S.leads || []).map(r => {
    const e = (S.leadEdits || {})[leadId(r)];
    return e && e.phone ? {...r, '학부모 연락처': e.phone, _ph: digits(e.phone), _origPh: r._ph} : r;
  });
  for (const r of leadsIn) {
    const k = norm(r['이름']) + '|' + r._ph, m = merged[k];
    if (!m) { merged[k] = {...r, _lead:true}; continue; }
    const latest = (r['신청일']||'') > (m['신청일']||'') ? {...r, _lead:true} : m;
    latest['설명회'] = uniq([...String(m['설명회']||'').split(', '), r['설명회']]).join(', ');
    merged[k] = latest;
  }
  // 재원생·퇴원생 찾기: ID 또는 이름+연락처 또는 연락처+현재 학년 (학교·이름 표기가 달라도 같은 학생으로 봄)
  // 같은 키에 재원생·퇴원생이 둘 다 있으면 재원생 우선
  const stById = new Map(), stByKey = new Map(), stByPhLv = new Map();
  const put = (m, k, v) => { if (!m.has(k)) m.set(k, v); };
  [['재원', S.active], ['퇴원', S.withdrawn]].forEach(([kind, obj]) => Object.values(obj).forEach(st => {
    put(stById, String(st.id), {kind, st});
    const lv = nowLevel(st.gLevel, st.gYear);
    [st.parentPhone, st.studentPhone].map(digits).filter(Boolean).forEach(d => {
      put(stByKey, norm(st.name) + '|' + d, {kind, st});
      if (lv != null) put(stByPhLv, d + '|' + lv, {kind, st});
    });
  }));
  const findSt = r => { const ph = rowPhone(r), lv = extLevel(r);
    return (r['ID'] && stById.get(String(r['ID']))) || stByKey.get(norm(r['이름']) + '|' + ph) || (ph && lv != null && stByPhLv.get(ph + '|' + lv)); };
  // 퇴원생과 같은 학생 → 퇴원생 정보(학년·ID·학생 연락처·학교·지역)로 맞춤. 학교는 학생 DB가 정확하므로 DB 값으로 바꿈
  const wdUsed = new Set();
  const asWithdrawn = (x, st) => {
    wdUsed.add(st.id); x._wd = st.id; x._inDB = '퇴원';
    if (st.gLevel != null) { x['학년'] = `${curGradeOf(st)} (퇴원생 DB)`; x._lv = st.gLevel; x._yr = st.gYear; }
    if (!x['ID']) x['ID'] = st.id;
    if (st.school) x['학교'] = st.school;
    if (!x['학생 연락처'] && st.studentPhone) x['학생 연락처'] = st.studentPhone;
    if (st.region) setRowRegion(x, st.region);
    return x;
  };
  let activeHidden = 0;
  const rows = [];
  const sameByTarget = new Map(), sameByLead = new Map();
  Object.entries(S.samePairs || {}).forEach(([key, v]) => { if (v !== 'same') return; const [lk, tk] = key.split('>'); sameByTarget.set(tk, lk); sameByLead.set(lk, tk); });
  for (const r of S.external.rows) {
    const k = norm(r['이름']) + '|' + rowPhone(r);
    let l = merged[k], lk = k;
    if (!l && sameByTarget.has(r._key) && merged[sameByTarget.get(r._key)]) { lk = sameByTarget.get(r._key); l = merged[lk]; }
    if (l) delete merged[lk];
    const hit = findSt(r);
    if (hit && hit.kind === '재원') { activeHidden++; continue; }        // 재원생은 외부생 DB에서 제외
    let x = l ? {...r, '설명회': l['설명회'], '신청일': l['신청일'], _base: r} : r;
    if (hit) { if (x === r) x = {...r, _base: r}; asWithdrawn(x, hit.st); }
    // 최근 신청서의 학교가 현재 학년에 맞으면 학교 갱신 (신청서를 웹에서 고친 학교가 있으면 그 값)
    if (l) { const le = (S.leadEdits || {})[leadId(l)]; upgradeSchool(x, (le && le.school) || l['학교'], l['신청일'], hit && hit.kind === '퇴원' ? hit.st : null); }
    if (l && lk !== k) x._sameMerged = lk + '>' + r._key;
    rows.push(x);
  }
  // 설명회 신청자 웹 보정값 (구글시트 원본은 그대로, 동기화돼도 유지)
  const leads = [];
  for (const l of Object.values(merged)) {
    const lkey = norm(l['이름']) + '|' + l._ph, tgt = sameByLead.get(lkey) || '';
    const e = (S.leadEdits || {})[leadId(l)], hit = findSt(l) || (tgt.startsWith('wd:') && S.withdrawn[tgt.slice(3)] ? {kind: '퇴원', st: S.withdrawn[tgt.slice(3)]} : null);
    if (hit && hit.kind === '재원') { activeHidden++; continue; }
    if (!e && !hit) { leads.push(l); continue; }
    const x = {...l};
    if (hit) { asWithdrawn(x, hit.st); upgradeSchool(x, l['학교'], l['신청일'], hit.st); if (tgt.startsWith('wd:')) x._sameMerged = lkey + '>' + tgt; }
    if (!e) { leads.push(x); continue; }
    x._edited = true;
    if (e.grade) { x['학년'] = e.grade + ' (웹 수정)'; x._lv = e._lv; x._yr = e._yr; }
    if (e.school) x['학교'] = e.school;
    if (e.memo) x['메모'] = e.memo;
    if (e.region) setRowRegion(x, e.region);
    leads.push(x);
  }
  // 외부생 DB·신청자에 없는 퇴원생 → 필요한 정보만 외부생 DB에 추가
  const wdRows = Object.values(S.withdrawn).filter(st => !wdUsed.has(st.id)).map(st => {
    const x = { 'ID': st.id, '이름': st.name, '학교': st.school || '', '학년': st.gLevel != null ? `${curGradeOf(st)} (퇴원생 DB)` : (st.grade || ''),
      '학부모 연락처': st.parentPhone || '', '학생 연락처': st.studentPhone || '',
      _ph: digits(st.parentPhone || st.studentPhone), _lv: st.gLevel, _yr: st.gYear, _region: '', _key: 'wd:' + st.id, _wd: st.id, _wdOnly: true, _inDB: '퇴원', _src: '퇴원생' };
    if (st.region) setRowRegion(x, st.region);
    return x;
  });
  EXT_ALL = [...rows, ...leads, ...wdRows];
  S.activeHidden = activeHidden; S.withdrawnShown = wdUsed.size + wdRows.length;
  markSameAndSiblings();
  S.schoolUpgraded = EXT_ALL.filter(r => r._origSchool).length;
  inferRegionsBySchool();
  if (regionIsDefault) regionSel = defaultRegionSel();
}
// 같은 연락처 안에서:
//  · 같은 학생 후보 = 신청서 ↔ 다른 자료, 성·현재 학년이 같고 이름 표기만 다름 (쌍둥이일 수 있어 자동으로 합치지 않고 결정받음)
//  · 형제 = 그 밖에 이름이 다른 학생
const rowKeyOf = r => r._lead ? norm(r['이름']) + '|' + r._ph : r._wdOnly ? 'wd:' + r._wd : r._key;
const pairKey = (a, b) => { const L = a._lead ? a : b, T = a._lead ? b : a; return rowKeyOf(L) + '>' + rowKeyOf(T); };
function markSameAndSiblings(){
  const byPh = new Map();
  EXT_ALL.forEach(r => { delete r._sameCand; delete r._sibs; const p = rowPhone(r); if (!p) return; if (!byPh.has(p)) byPh.set(p, []); byPh.get(p).push(r); });
  let cnt = 0;
  for (const grp of byPh.values()) {
    if (grp.length < 2) continue;
    for (const a of grp) {
      const others = grp.filter(b => b !== a && norm(b['이름']) !== norm(a['이름']));
      const cands = others.filter(b => !!a._lead !== !!b._lead && String(a['이름'] || '')[0] === String(b['이름'] || '')[0]
        && extLevel(a) != null && extLevel(a) === extLevel(b) && !(S.samePairs || {})[pairKey(a, b)]);
      if (cands.length) { a._sameCand = cands; cnt++; }
      const sibs = others.filter(b => !cands.includes(b));
      if (sibs.length) a._sibs = uniq(sibs.map(b => `${b['이름']}(${extGradeKey(b)})`));
    }
  }
  S.sameCandCount = cnt;
}
async function decideSame(r){
  const c = r._sameCand || [];
  const line = x => `<b>${esc(x['이름'])}</b> · ${esc(x['학교'] || '학교 없음')} · ${esc(extGradeKey(x))} · ${esc(x._lead ? '신청서 ' + (x['신청일'] || '') : x._wdOnly ? '퇴원생' : '외부생 DB')}`;
  modal(`<h3>같은 학생인가요?</h3>
    <p class="muted">연락처 ${esc(r['학부모 연락처'] || fmtPhone(rowPhone(r)))} · 성과 현재 학년이 같고 이름만 다르게 적혀 있습니다.</p>
    <ul style="line-height:2">${[r, ...c].map(x => `<li>${line(x)}</li>`).join('')}</ul>
    <p class="muted">같은 학생이면 신청 내역을 기존 줄에 합쳐 한 줄로 보여줍니다. 쌍둥이·형제면 [다른 학생]을 누르세요. 결정은 저장되어 다음에도 유지됩니다.</p>
    <div class="row" style="justify-content:flex-end"><button class="btn" onclick="closeModal()">나중에</button>
      <button class="btn" id="sameNo">다른 학생</button><button class="btn primary" id="sameYes">같은 학생으로 합치기</button></div>`);
  const save = async v => {
    const pairs = {...(S.samePairs || {})};
    c.forEach(b => { pairs[pairKey(r, b)] = v; });
    await run('저장 중…', () => Store.saveMeta({ samePairs: pairs }));
    S.samePairs = pairs; log('같은 학생 결정', '', `${r['이름']} ↔ ${c.map(b => b['이름']).join(', ')}: ${v === 'same' ? '같은 학생' : '다른 학생'}`);
    closeModal(); rebuildExt(); renderExternal();
  };
  $('#sameYes').onclick = () => save('same');
  $('#sameNo').onclick = () => save('diff');
}
async function undoSame(r){
  if (!confirm(`${r['이름']} 줄의 '같은 학생으로 합치기'를 취소할까요?\n다시 두 줄로 나뉘고 '같은 학생?' 표시가 다시 나옵니다.`)) return;
  const pairs = {...(S.samePairs || {})}; delete pairs[r._sameMerged];
  await run('저장 중…', () => Store.saveMeta({ samePairs: pairs }));
  S.samePairs = pairs; rebuildExt(); renderExternal();
}

// 4) 연락처 하나로 모든 기록 보기 (업로드 자료 · 신청서 · 재원/퇴원 · 수신거부), 날짜순
function showHistory(r){
  const ph = rowPhone(r); if (!ph) return alert('연락처가 없습니다.');
  const ev = [];
  S.external.rows.filter(x => rowPhone(x) === ph).forEach(x => ev.push({ d: x._edited || '', when: x._yr ? x._yr + '학년도 자료' : '', what: '외부생 DB (' + (x._src || '업로드') + ')', name: x['이름'], school: x['학교'], grade: x['학년'], note: x['메모'] || '' }));
  (S.leads || []).forEach(x => { const e = (S.leadEdits || {})[leadId(x)] || {}; if ((e.phone ? digits(e.phone) : x._ph) !== ph) return;
    ev.push({ d: x['신청일'] || '', when: x['신청일'] || '', what: String(x['상태'] || '신청').replace(/ 신청$/, '') + ' 신청: ' + String(x._src || '').split(':').slice(1).join(':'), name: x['이름'], school: e.school || x['학교'], grade: x['학년'], note: e.memo || '' }); });
  [['재원생', S.active], ['퇴원생', S.withdrawn]].forEach(([kind, obj]) => Object.values(obj).forEach(st => {
    if (![st.parentPhone, st.studentPhone].map(digits).includes(ph)) return;
    ev.push({ d: st.firstSeen || '', when: st.firstSeen || '', what: '재원 등록', name: st.name, school: st.school, grade: curGradeOf(st), note: (st.classes || []).map(c => c.name).join(', ') });
    (st.history || []).forEach(h => ev.push({ d: h.slice(0, 10), when: h.slice(0, 10), what: h.slice(11), name: st.name, school: '', grade: '', note: '' }));
    ev.push({ d: '~', when: '현재', what: kind, name: st.name, school: st.school, grade: curGradeOf(st), note: kind === '퇴원생' ? '퇴원 ' + (st.withdrawnAt || '').slice(0, 7) : '' });
  }));
  if (S.optOut[ph]) ev.push({ d: S.optOut[ph].at || '', when: S.optOut[ph].at || '', what: '수신거부 등록', name: S.optOut[ph].name, school: '', grade: '', note: S.optOut[ph].memo || '' });
  ev.sort((a, b) => (b.d === '~') - (a.d === '~') || ko(b.d, a.d));
  modal(`<h3>연락처 기록: ${esc(fmtPhone(ph))}</h3>
    <div class="tablewrap" style="max-height:60vh"><table class="pv"><thead><tr><th>날짜</th><th>내용</th><th>이름</th><th>학교</th><th>학년</th><th>비고</th></tr></thead><tbody>
    ${ev.map(x => `<tr><td>${esc(x.when)}</td><td>${esc(x.what)}</td><td>${esc(x.name)}</td><td>${esc(x.school)}</td><td>${esc(x.grade)}</td><td class="muted" style="white-space:normal">${esc(x.note)}</td></tr>`).join('') || '<tr><td colspan="6">기록이 없습니다.</td></tr>'}
    </tbody></table></div>
    <p class="muted">업로드 자료는 정확한 날짜가 없어 '몇 학년도 자료'로 표시합니다.</p>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" onclick="closeModal()">닫기</button></div>`);
}

// 5) 학교와 지금 학년의 학교급이 안 맞음 (퇴원 뒤 진학 등)
const schoolMismatch = (school, lv) => { const a = schoolBand(school), b = lvSchoolBand(lv); return !!(a && b && a !== b); };

function setRowRegion(x, region){ const [sd, gu] = region.split(' '); x._region = region; x['시도'] = sd; if (gu) x['시군구'] = gu; }
// 학교 이름 정규화: 서원초등학교/서원초 → 서원초, 동덕여자중학교/동덕여중 → 동덕여중
// 같은 학생인데 학교가 다를 때: 최근 신청서의 학교가 현재 학년의 학교급(초·중·고)에 맞으면 그 학교로 갱신
//  · 신청서 학교가 학년과 안 맞으면(예: 지금 중2인데 초등학교) 그대로
//  · 퇴원생은 퇴원한 뒤에 들어온 신청서일 때만 (퇴원 당시 학교는 배치생 리스트가 정확)
//  · 저장하지 않고 화면·다운로드에만 적용 (원래 학교는 _origSchool)
const schoolBand = s => { const t = String(s || '').replace(/\(.*?\)/g, '').replace(/\s/g, ''); return /(초|초등학교|초교)$/.test(t) ? 1 : /(중|중학교)$/.test(t) ? 2 : /(고|고등학교|고교)$/.test(t) ? 3 : 0; };
const lvSchoolBand = lv => lv == null ? 0 : lv <= 6 ? 1 : lv <= 9 ? 2 : lv <= 12 ? 3 : 0;
function upgradeSchool(x, newer, when, st){
  if (!newer || schoolKey(newer) === schoolKey(x['학교'])) return;
  if (st && (!when || when < (st.withdrawnAt || ''))) return;
  const want = lvSchoolBand(extLevel(x)), cur = schoolBand(x['학교']), nw = schoolBand(newer);
  if (want && nw && nw !== want) return;
  if (want && !nw && cur === want) return;
  x._origSchool = x['학교'] || '(없음)'; x['학교'] = newer; x._schoolFrom = when || '신청서';
}
const schoolKey = s => String(s||'').replace(/\s/g,'').replace(/등학교$/,'').replace(/학교$/,'').replace(/여자/,'여');
// 지역이 없는 학생은 학교 이름으로 지역 추정 (외부생 DB 안에서 같은 학교 학생들의 지역이 80% 이상 한 곳일 때만)
function inferRegionsBySchool(){
  const stat = new Map();
  for (const r of EXT_ALL) {
    if (r._rg) { delete r._rg; r._region = ''; }      // 이전 추정값은 다시 계산
    const k = schoolKey(r['학교']);
    if (!r._region || k.length < 2) continue;
    const m = stat.get(k) || {}; m[r._region] = (m[r._region] || 0) + 1; stat.set(k, m);
  }
  const guess = new Map();
  for (const [k, m] of stat) {
    const tot = Object.values(m).reduce((a, b) => a + b, 0), [top, n] = Object.entries(m).sort((a, b) => b[1] - a[1])[0];
    if (n / tot >= 0.8) guess.set(k, top);
  }
  let cnt = 0;
  for (const r of EXT_ALL) {
    if (r._region) continue;
    const g = guess.get(schoolKey(r['학교']));
    if (g) { r._region = g; r._rg = 1; cnt++; }
  }
  S.regionGuessCount = cnt;
  // 학교→지역 대응표를 작게 따로 저장 → 재원생·퇴원생 화면에서 외부생 DB를 불러오지 않고도 지역 추정
  const table = Object.fromEntries([...guess].sort((a, b) => ko(a[0], b[0])));
  if (guess.size && JSON.stringify(table) !== JSON.stringify(S.schoolRegions || {})) {
    S.schoolRegions = table;
    Store.saveMeta({ schoolRegions: table }).catch(err => console.error('schoolRegions', err));
  }
}
// 재원생·퇴원생 지역: 직접 입력한 지역 → 없으면 학교 이름으로 추정
const studentRegion = st => st.region ? { g: st.region, guess: false } : { g: (S.schoolRegions || {})[schoolKey(st.school)] || '', guess: true };
// '설명회' 칸에는 설명회·입학고사 신청 내역이 함께 들어 있어 화면·다운로드에서는 '신청 내역'으로 표시
const colLabel = c => c === '설명회' ? '신청 내역' : c;
function extCols(){
  const cols = S.external.cols.length ? [...S.external.cols] : (S.leads.length ? [...LEAD_COLS] : []);
  if (S.leads.length) ['신청일','설명회'].forEach(c => { if (!cols.includes(c)) cols.push(c); });
  if (!cols.includes('메모') && EXT_ALL.some(r => r['메모'])) cols.push('메모');
  if (EXT_ALL.some(r => r._wd)) ['ID','학생 연락처'].forEach(c => { if (!cols.includes(c)) cols.unshift(c); });
  return cols.filter(c => !DROP_COLS.has(c));
}

// 외부생 DB는 용량이 커서 외부생 탭을 처음 열 때 불러옴
let extLoaded = false, extDirty = false;
async function ensureExternal(){
  if (extLoaded) return;
  busy('외부생 DB 불러오는 중…');
  try { setExternal(await Store.loadExternal()); extLoaded = true; renderExternal(); }
  catch(e){ console.error(e); alert('외부생 DB를 불러오지 못했습니다.\n' + e.message); }
  finally { busy(''); }
}

// 시도+시군구 → '서울 서초구'. 시도/구 칸이 비면 주소에서
function regionOf(r){
  return ((r['시도'] || r['시군구']) ? parseRegion(`${r['시도']||''} ${r['시군구']||''}`) : '') || parseRegion(r['주소']);
}

// 여러 시트 업로드 + 학년 갱신 (externalUpload 대체)
// 1) 모든 시트에서 표를 찾아 시트별 미리보기 → 2) 포함할 시트·지역 지정·갱신 옵션 선택 → 3) 계획(plan) 계산 후 반영
let extPending = null;
const cleanVal = v => { const s = String(v ?? '').trim(); return /^null$/i.test(s) ? '' : s; };
const extKeyOf = r => r['ID'] ? 'id:' + r['ID'] : (r['이름'] ? norm(r['이름']) + '|' + r._ph : (r._ph ? 'ph:' + r._ph + '|' + (r._lv ?? '') : null));

// 시트 하나 → 표준 열 이름으로 바꾼 행 목록
function parseExtSheet(sheet, baseYear){
  const t = locateTable([sheet], EXT_FIELDS, ['phone']);
  if (!t) return null;
  const {hi, map} = t;
  const body = sheet.rows.slice(hi+1).filter(row => row.some(c => cleanVal(c)));
  const byIdx = {}; Object.entries(map).forEach(([f,i]) => byIdx[i] = EXT_CANON[f]);
  const header = sheet.rows[hi].map((h,i) => byIdx[i] || String(h).trim() || `열${i+1}`);
  const used = header.map((h,i) => body.some(row => cleanVal(row[i])));
  const rows = [];
  for (const row of body) {
    const r = {}; header.forEach((h,i) => { if (!used[i]) return; const v = cleanVal(row[i]); if (v) r[h] = v; });
    ['학부모 연락처','학생 연락처','학부모 연락처2'].forEach(c => { if (r[c]) r[c] = fmtPhone(r[c]); });
    r._ph = digits(r['학부모 연락처']);
    if (!r._ph) continue;                                  // 학부모 연락처 없는 행은 제외
    r._lv = parseGrade(r['학년']); r._yr = baseYear;        // 학년 칸 글자 기준 (시트 이름은 보지 않음)
    r._region = regionOf(r);
    r._src = sheet.name;
    r._key = extKeyOf(r);
    rows.push(r);
  }
  const got = Object.keys(map).map(f => EXT_CANON[f]).filter(Boolean);
  return { name: sheet.name, rows, cols: header.filter((h,i) => used[i]), got, hasRegion: rows.some(r => r._region) };
}

async function externalUpload(fname, sheets){
  await ensureExternal();
  const baseYear = +$('#eBaseYear').value || CUR_YEAR;
  const parsed = sheets.map(sh => parseExtSheet(sh, baseYear)).filter(p => p && p.rows.length);
  if (!parsed.length) return alert('학부모 연락처 열이 있는 시트를 찾지 못했습니다.');
  extPending = { fname, baseYear, parsed, opt: parsed.map(p => ({on:true, region:''})), upd:true, updW:true };
  renderExtPreview();
}

// 반영 계획: 신규 행 / 기존 행 수정 / 퇴원생 학년 수정 (데이터는 아직 바꾸지 않음)
function planExt(){
  const {parsed, opt, upd, updW, baseYear} = extPending;
  const replace = document.querySelector('input[name=eMode]:checked').value === 'replace';
  const existing = replace ? [] : S.external.rows;
  const byKey = new Map(), byNP = new Map(), byPhLv = new Set();
  const indexRow = r => { if (r._key) byKey.set(r._key, r); if (r['이름']) byNP.set(norm(r['이름']) + '|' + rowPhone(r), r); byPhLv.add(rowPhone(r) + '|' + nowLevel(r._lv, r._yr, S.settings.extPromote)); };
  existing.forEach(indexRow);
  const fileSeen = new Map(), newRows = [], newSet = new Set(), patches = new Map();   // patches: 기존 행 → 바뀐 행
  let gradeFix = 0, filled = 0, dupInFile = 0, namelessSkip = 0;
  const FILL = ['ID','학교','시도','시군구','동','주소','상태','학생 연락처','학부모 연락처2'];
  parsed.forEach((p, si) => {
    if (!opt[si].on) return;
    const forced = opt[si].region.trim();
    for (const r0 of p.rows) {
      const r = {...r0};
      if (forced) { const g = parseRegion(forced); r._region = g; const [sd, gu] = g.split(' '); if (!r['시도'] && gu) r['시도'] = sd; if (!r['시군구']) r['시군구'] = gu || sd; }
      const f = fileSeen.get(r._key);
      if (f) { dupInFile++; FILL.forEach(c => { if (!f[c] && r[c]) f[c] = r[c]; }); continue; }   // 파일 안 중복: 앞 시트 우선, 빈 칸만 보충
      fileSeen.set(r._key, r);
      let e = byKey.get(r._key) || (r['이름'] ? byNP.get(norm(r['이름']) + '|' + r._ph) : null);
      if (!e && !r['이름'] && byPhLv.has(r._ph + '|' + r._lv)) { namelessSkip++; continue; }   // 이름 없는 행: 같은 번호·학년이 이미 있으면 건너뜀
      if (!e) { newRows.push(r); newSet.add(r); indexRow(r); continue; }
      if (newSet.has(e)) continue;
      const cur = patches.get(e) || {orig:e, next:{...e}};
      if (cur.next._rg) { delete cur.next._rg; cur.next._region = ''; }
      let ch = false;
      if (upd && r._lv != null && nowLevel(r._lv, r._yr, S.settings.extPromote) !== nowLevel(cur.next._lv, cur.next._yr, S.settings.extPromote)) {
        cur.next['학년'] = r['학년']; cur.next._lv = r._lv; cur.next._yr = r._yr; gradeFix++; ch = true;
      }
      let fillCh = false;
      FILL.forEach(c => { if (!cur.next[c] && r[c]) { cur.next[c] = r[c]; fillCh = true; } });
      if (!cur.next._region && r._region) { cur.next._region = r._region; fillCh = true; }
      if (fillCh) { cur.next._region = cur.next._region || regionOf(cur.next); filled++; ch = true; }
      if (ch) patches.set(e, cur);
    }
  });
  // 퇴원생 학년 (이름 + 학부모/학생 연락처가 같은 경우만)
  const wUpdates = [];
  if (updW) {
    for (const w of Object.values(S.withdrawn)) {
      const m = [w.parentPhone, w.studentPhone].map(digits).filter(Boolean).map(d => fileSeen.get(norm(w.name) + '|' + d)).find(Boolean);
      if (m && m._lv != null && nowLevel(m._lv, m._yr) !== nowLevel(w.gLevel, w.gYear)) wUpdates.push({w, lv:m._lv, yr:m._yr, text:m['학년']});
    }
  }
  return {replace, newRows, patches:[...patches.values()], gradeFix, filled, dupInFile, namelessSkip, wUpdates};
}

function renderExtPreview(){
  const P = extPending, plan = planExt();
  const regions = uniq(EXT_ALL.map(r => r._region)).sort(ko);
  modal(`<h3>외부생 DB 업로드 확인</h3>
    <p class="muted">${esc(P.fname)} · 학년 기준 ${P.baseYear}학년도 · 학년은 각 행의 '학년' 칸 글자 기준 (예: 중2 (grade 7) → 중2)</p>
    <table class="pv"><thead><tr><th>포함</th><th>시트</th><th>행</th><th>인식한 열</th><th>지역 지정</th></tr></thead><tbody>
    ${P.parsed.map((p,i) => `<tr><td><input type="checkbox" data-pvon="${i}" ${P.opt[i].on?'checked':''}></td><td><b>${esc(p.name)}</b></td><td>${p.rows.length.toLocaleString()}</td>
      <td class="muted" style="white-space:normal;max-width:260px">${esc(p.got.join(', '))}${p.got.includes('이름') ? '' : ' <span style="color:var(--warn)">(이름 없음)</span>'}</td>
      <td><input data-pvreg="${i}" list="pvRegions" value="${esc(P.opt[i].region)}" placeholder="${p.hasRegion ? '파일의 지역 사용' : '예) 서울 서초구'}" style="width:130px"></td></tr>`).join('')}
    </tbody></table>
    <datalist id="pvRegions">${regions.map(r => `<option value="${esc(r)}">`).join('')}</datalist>
    <div style="margin:12px 0">
      <label class="radio"><input type="checkbox" id="pvUpd" ${P.upd?'checked':''}> 기존 학생과 학년이 다르면 <b>이 파일 학년으로 수정</b></label><br>
      <label class="radio"><input type="checkbox" id="pvUpdW" ${P.updW?'checked':''}> 퇴원생 학년도 수정 (이름+연락처가 같은 경우)</label>
    </div>
    <div class="info">
      ${plan.replace ? `<div class="alert" style="font-size:15px">⚠ <b>전체 교체 모드</b>: 기존 외부생 DB ${S.external.rows.length.toLocaleString()}건을 <b>모두 지우고</b> 이 파일 내용만 남깁니다.<br>기존 DB에 더하려면 취소 후 '기존 DB에 추가'를 선택하세요.</div>` : ''}
      신규 추가 <b>${plan.newRows.length.toLocaleString()}</b>건
      · 기존 학생 학년 수정 <b>${plan.gradeFix.toLocaleString()}</b>건
      · 빈 칸(학교·지역 등) 보충 <b>${plan.filled.toLocaleString()}</b>건
      ${plan.wUpdates.length ? ` · 퇴원생 학년 수정 <b>${plan.wUpdates.length}</b>명` : ''}<br>
      <span class="muted">파일 안 중복 ${plan.dupInFile.toLocaleString()}건은 1건으로 합침 (앞 시트 우선)${plan.namelessSkip ? ` · 이름 없는 행 중 같은 번호·학년이 이미 있는 ${plan.namelessSkip.toLocaleString()}건 제외` : ''}</span>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeModal()">취소</button><button class="btn primary" onclick="applyExtUpload()">반영하기</button></div>`);
}
$('#modal').addEventListener('change', e => {
  if (!extPending || !$('#modal .pv')) return;
  const el = e.target;
  if (el.dataset.pvon != null) extPending.opt[+el.dataset.pvon].on = el.checked;
  else if (el.dataset.pvreg != null) extPending.opt[+el.dataset.pvreg].region = el.value;
  else if (el.id === 'pvUpd') extPending.upd = el.checked;
  else if (el.id === 'pvUpdW') extPending.updW = el.checked;
  else return;
  e.stopPropagation(); renderExtPreview();
});

async function applyExtUpload(){
  const P = extPending, plan = planExt();
  if (plan.replace && S.external.rows.length && !confirm(`기존 외부생 DB ${S.external.rows.length.toLocaleString()}건을 모두 지우고 교체할까요?`)) return;
  const cols = plan.replace ? [] : [...S.external.cols];
  P.parsed.forEach((p,i) => { if (P.opt[i].on) p.cols.forEach(c => { if (!cols.includes(c) && !DROP_COLS.has(c)) cols.push(c); }); });
  if (plan.newRows.some(r => r['시도']) && !cols.includes('시도')) cols.push('시도');
  if (plan.newRows.some(r => r['시군구']) && !cols.includes('시군구')) cols.push('시군구');
  cols.sort((a,b) => { const ia = EXT_ORDER.indexOf(a), ib = EXT_ORDER.indexOf(b); return (ia<0?99:ia) - (ib<0?99:ib); });
  closeModal();
  await run(`저장 중… (신규 ${plan.newRows.length.toLocaleString()}건 · 수정 ${plan.patches.length.toLocaleString()}건)`, async () => {
    if (plan.replace) await Store.replaceExternal(cols, plan.newRows);
    else {
      // 기존 행 수정: 저장 묶음(chunk)별로 한 번에
      const byChunk = {};
      plan.patches.forEach(({orig, next}) => { next._edited = today(); (byChunk[orig._chunk] ||= []).push({orig, next}); });
      for (const [chunk, pairs] of Object.entries(byChunk)) await Store.patchExternalRows(chunk, pairs);
      await Store.appendExternal(cols, plan.newRows);
    }
    if (plan.wUpdates.length) {
      await Store.writeStudents(plan.wUpdates.map(u => ({id:u.w.id, data:{grade:u.text, gLevel:u.lv, gYear:u.yr, updatedAt:today()}})));
      plan.wUpdates.forEach(u => Object.assign(u.w, {grade:u.text, gLevel:u.lv, gYear:u.yr}));
    }
    setExternal(await Store.loadExternal());
    log('외부생 업로드', P.fname, `신규 ${plan.newRows.length} · 학년 수정 ${plan.gradeFix} · 빈칸 보충 ${plan.filled}${plan.wUpdates.length?` · 퇴원생 학년 ${plan.wUpdates.length}`:''} (기준 ${P.baseYear}년, 시트 ${P.opt.filter(o=>o.on).length}개${plan.replace ? ', 전체 교체' : ''})`);
  });
  extPending = null;
  document.querySelector('input[name=eMode][value=append]').checked = true;   // 실수로 다음 업로드까지 교체되지 않도록 항상 '추가'로 되돌림
  renderExternal(); renderWithdrawn(); renderBackup();
  alert(`외부생 DB 반영 완료\n신규 ${plan.newRows.length.toLocaleString()}건 · 학년 수정 ${plan.gradeFix.toLocaleString()}건 · 빈 칸 보충 ${plan.filled.toLocaleString()}건${plan.wUpdates.length?`\n퇴원생 학년 수정 ${plan.wUpdates.length}명`:''}`);
}

async function clearExternal(){
  await ensureExternal();
  if (!S.external.rows.length) return;
  if (!confirm(`외부생 DB ${S.external.rows.length.toLocaleString()}건을 모두 삭제할까요? 되돌릴 수 없습니다.`)) return;
  await run('삭제 중…', () => Store.replaceExternal([], []));
  S.external = {cols:[], rows:[]}; rebuildExt(); log('외부생 DB 비우기','',''); renderExternal(); renderBackup();
}
// 학년·지역 조건 → 수신거부 제외 → (옵션) 같은 연락처 1건만
function filteredExternal(){
  const mode = rMode(), dedupe = $('#eDedupe').checked;
  let optOut = 0, dupPhone = 0; const phones = new Set();
  // 검색: 쉼표로 여러 단어 → 하나라도 맞으면 표시 (예: '26년 1월, 26년 2월'). 숫자 4자리 이상이면 연락처 검색
  const src = $("#eSource").value, terms = $('#eSearch').value.split(',').map(t => t.trim()).filter(Boolean);
  const hitTerm = (r, q) => /\d{4}/.test(q) && !/[년월]/.test(q) ? rowPhone(r).includes(q.replace(/\D/g,'')) : ['이름','학교','주소','메모','설명회'].some(c => String(r[c]||'').replace(/\s/g,'').includes(q.replace(/\s/g,'')));
  const list = EXT_ALL.filter(r => {
    if (terms.length && !terms.some(q => hitTerm(r, q))) return false;
    if (src==="upload" && (r._lead || r._wdOnly)) return false;
    if (src==="wd" && !r._wd) return false;
    if (src==="upgraded" && !r._origSchool) return false;
    if (src==="same" && !r._sameCand) return false;
    if (src==="lead" && !r["설명회"]) return false;
    if (src==="leadNew" && !(r._lead && !r._inDB)) return false;     // 신청자 중 외부생·재원·퇴원 DB 어디에도 없는 사람
    if (gradeOff.has(extGradeKey(r))) return false;
    const rk = r._region || '__none';
    if (mode==='include' && !regionSel.has(rk)) return false;
    if (mode==='exclude' && regionSel.has(rk)) return false;
    const ph = rowPhone(r);
    if (ph && S.optOut[ph]) { optOut++; return false; }
    if (dedupe && ph) { if (phones.has(ph)) { dupPhone++; return false; } phones.add(ph); }
    return true;
  });
  list.optOut = optOut; list.dupPhone = dupPhone;
  return list;
}
function renderExternal(){
  const rows = EXT_ALL;
  const gCount = {}; rows.forEach(r => { const k = extGradeKey(r); gCount[k] = (gCount[k]||0)+1; });
  const rCount = {}; rows.forEach(r => { const k = r._region || '__none'; rCount[k] = (rCount[k]||0)+1; });
  const withRegion = rows.length - (rCount.__none||0);
  $('#eStats').innerHTML = !extLoaded ? '' : `<div class="stat"><b>${rows.length.toLocaleString()}</b>건 외부생 DB</div>${S.schoolUpgraded ? `<div class="stat" title="최근 신청서 기준으로 학교가 바뀐 학생"><b>${S.schoolUpgraded.toLocaleString()}</b>건 학교 자동 갱신</div>` : ''}${S.sameCandCount ? `<div class="stat warn" title="출처 선택에서 '같은 학생 확인 필요'로 모아 볼 수 있습니다"><b>${S.sameCandCount.toLocaleString()}</b>건 같은 학생 확인 필요</div>` : ''}<div class="stat"><b>${withRegion.toLocaleString()}</b>건 지역 입력됨${S.regionGuessCount ? ` <span class="muted">(학교로 추정 ${S.regionGuessCount.toLocaleString()}건 포함)</span>` : ''}</div>${gCount['미분류']?`<div class="stat warn"><b>${gCount['미분류']}</b>건 학년 미분류</div>`:''}<div class="stat"><b>${S.leads.length.toLocaleString()}</b>건 설명회·입학고사 신청 <span class="muted">(구글시트 자동 연동${S.leadsMeta?.lastSync ? ' · ' + new Date(S.leadsMeta.lastSync).toLocaleString('ko-KR') : ' · 아직 연동 전'})</span></div><div class="stat"><b>${Object.keys(S.optOut).length}</b>건 수신거부 번호 (자동 제외)</div>${S.withdrawnShown ? `<div class="stat"><b>${S.withdrawnShown.toLocaleString()}</b>명 퇴원생 포함</div>` : ''}${S.activeHidden ? `<div class="stat"><b>${S.activeHidden.toLocaleString()}</b>건 재원생이라 제외</div>` : ''}`;
  // 학년
  const gKeys = Object.keys(gCount).sort((a,b)=>(a==='미분류')-(b==='미분류') || (parseGrade(a)??0)-(parseGrade(b)??0));
  $('#eGrades').innerHTML = gKeys.length ? gKeys.map(k=>`<label class="chip ${gradeOff.has(k)?'':'on'}"><input type="checkbox" data-grade="${esc(k)}" ${gradeOff.has(k)?'':'checked'}>${esc(k)} <small>${gCount[k].toLocaleString()}</small></label>`).join('') : '<span class="muted">데이터가 없습니다.</span>';
  // 권역 빠른 선택
  const present = new Set(Object.keys(rCount));
  $('#ePresets').innerHTML = withRegion ? '<span class="muted">권역 선택:</span> ' + Object.entries(REGION_PRESETS).map(([name, regs]) => {
    const have = regs.filter(k => present.has(k)), on = have.length && have.every(k => regionSel.has(k));
    return `<button class="btn sm ${on?'primary':''}" data-preset="${esc(name)}" ${have.length?'':'disabled'} title="${esc(regs.join(', '))}">${esc(name)}</button>`; }).join(' ') + ' <button class="btn sm" onclick="resetRegions()" title="강남구·서초구·동작구·용산구·관악구·과천시·지역 미입력만 선택">↺ 기본값</button>' : '';
  // 지역 (시도별 묶음)
  const groups = {};
  Object.keys(rCount).filter(k=>k!=='__none').forEach(k => { const sd = k.split(' ')[0]; (groups[sd] ||= []).push(k); });
  const tot = sd => groups[sd].reduce((s,k)=>s+rCount[k],0);
  const sidos = Object.keys(groups).sort((a,b)=>tot(b)-tot(a));
  let html = '';
  if (!withRegion) html = '<p class="muted">지역이 입력된 DB가 없습니다.</p>';
  for (const sd of sidos) {
    const ks = groups[sd].sort((a,b)=>rCount[b]-rCount[a]);
    const all = ks.every(k=>regionSel.has(k));
    // 시도별로 한 줄: [☐ 서울 전체] 칩 칩 …
    html += `<div class="chips sido"><label class="chip sido-h ${all?'on':''}"><input type="checkbox" data-sido="${esc(sd)}" ${all?'checked':''}>${esc(sd)} 전체 <small>${tot(sd).toLocaleString()}</small></label>`
      + ks.map(k=>`<label class="chip ${regionSel.has(k)?'on':''}"><input type="checkbox" data-region="${esc(k)}" ${regionSel.has(k)?'checked':''}>${esc(k===sd?sd:k.slice(sd.length+1))} <small>${rCount[k].toLocaleString()}</small></label>`).join('') + '</div>';
  }
  if (rCount.__none) html += `<div class="chips sido"><label class="chip ${regionSel.has('__none')?'on':''}"><input type="checkbox" data-region="__none" ${regionSel.has('__none')?'checked':''}>지역 미입력 <small>${rCount.__none.toLocaleString()}</small></label></div>`;
  $('#eRegions').innerHTML = html;
  $('#eRegions').classList.toggle('disabled', rMode()==='all');
  renderExternalResult();
}
/* ---------- 결과 표: 열 선택 · 정렬 ---------- */
// 표시할 열: '현재 학년', '지역(인식)' + 데이터 열. 숨긴 열은 이 PC 브라우저에 기억
const VCOL_GRADE = '현재 학년', VCOL_REGION = '지역(인식)';
const allViewCols = () => [VCOL_GRADE, VCOL_REGION, ...extCols()];
let hiddenCols = new Set();
try { hiddenCols = new Set(JSON.parse(localStorage.getItem('extHiddenCols') || '[]')); } catch(e) {}
const saveHidden = () => { try { localStorage.setItem('extHiddenCols', JSON.stringify([...hiddenCols])); } catch(e) {} };
const viewCols = () => allViewCols().filter(c => !hiddenCols.has(c));
const cellVal = (r, c) => c === VCOL_GRADE ? extGradeKey(r) : c === VCOL_REGION ? (r._region ? r._region + (r._rg ? ' (학교 추정)' : '') : '') : (r[c] ?? '');
// 정렬: 처음엔 업로드한 순서 그대로. 열 제목 클릭 → 오름차순 → 내림차순 → 원래 순서
let extSort = null;
function sortExt(list){
  if (!extSort) return list;
  const {col, dir} = extSort;
  const key = col === VCOL_GRADE ? (r => extLevel(r) ?? 999) : col === VCOL_REGION ? (r => r._region || '\uffff') : (r => String(r[col] ?? '') || '\uffff');
  const num = col === VCOL_GRADE || (col === 'ID' && list.every(r => !r['ID'] || /^\d+$/.test(r['ID'])));
  return list.slice().sort((a, b) => {
    const x = key(a), y = key(b);
    let d = num && col !== VCOL_REGION ? ((col === 'ID' ? +x || Infinity : x) - (col === 'ID' ? +y || Infinity : y)) : ko(x, y);
    if (!d && col !== '이름') d = ko(a['이름'], b['이름']) * dir;   // 같으면 이름 순
    return d * dir;
  });
}
function toggleColPanel(){
  const p = $('#eColPanel');
  if (p.style.display === 'block') { p.style.display = 'none'; return; }
  p.innerHTML = `<div class="row" style="margin-bottom:6px"><b>표시할 열</b><button class="btn sm" data-colall="1">전체 표시</button><button class="btn sm" data-colall="0">전체 숨김</button></div>`
    + allViewCols().map(c => `<label class="chip ${hiddenCols.has(c)?'':'on'}"><input type="checkbox" data-vcol="${esc(c)}" ${hiddenCols.has(c)?'':'checked'}>${esc(colLabel(c))}</label>`).join('');
  p.style.display = 'block';
}
$('#eColPanel').addEventListener('change', e => {
  const c = e.target.dataset && e.target.dataset.vcol; if (c == null) return;
  e.stopPropagation();
  e.target.checked ? hiddenCols.delete(c) : hiddenCols.add(c);
  e.target.parentElement.classList.toggle('on', e.target.checked);
  saveHidden(); renderExternalResult();
});
$('#eColPanel').addEventListener('click', e => {
  const a = e.target.dataset && e.target.dataset.colall; if (a == null) return;
  hiddenCols = a === '1' ? new Set() : new Set(allViewCols().filter(c => c !== '이름'));
  saveHidden(); $('#eColPanel').style.display = 'none'; toggleColPanel(); renderExternalResult();
});
document.addEventListener('click', e => { if (!e.target.closest('#eColPanel') && !e.target.closest('#eColBtn')) $('#eColPanel').style.display = 'none'; });

function renderExternalResult(){
  const list = filteredExternal(), mode = rMode();
  const boxes = [...document.querySelectorAll('[data-grade]')], gSel = boxes.filter(c=>c.checked).map(c=>c.dataset.grade);
  const rLbl = [...regionSel].map(k=>k==='__none'?'지역 미입력':k);
  $('#eResultCount').textContent = `— ${list.length.toLocaleString()}건`;
  $('#eSummary').textContent = `학년: ${gSel.length===boxes.length?'전체':(gSel.join(', ')||'선택 없음')} / 지역: `
    + (mode==='all' ? '전체' : mode==='include' ? `${rLbl.join(', ')||'선택 없음'} 만` : `${rLbl.join(', ')||'없음'} 제외`)
    + (list.optOut ? ` · 수신거부 ${list.optOut}건 제외` : '') + (list.dupPhone ? ` · 같은 연락처 ${list.dupPhone}건 제외` : '')
    + (list.length>200?' · 미리보기는 200건까지 표시':'');
  const cols = viewCols();
  extView = sortExt(list).slice(0,200);
  const arrow = c => extSort && extSort.col === c ? (extSort.dir > 0 ? ' ▲' : ' ▼') : '';
  const td = (r, c, i) => c === VCOL_GRADE ? `<td><span class="grade-now ${extLevel(r)==null?'none':''}">${esc(extGradeKey(r))}</span></td>`
    : c === VCOL_REGION ? `<td>${esc(r._region)}${r._rg ? ' <span class="muted" title="학교 이름으로 추정한 지역">(학교)</span>' : ''}</td>`
    : c === '학년' ? `<td class="dim">${esc(r[c])}</td>`
    : c === '이름' ? `<td>${esc(r[c])}${r._sameCand ? ` <span class="tag warn-tag clickable" data-same="${i}" title="같은 연락처에 이름만 다른 같은 학년 학생이 있습니다. 눌러서 결정">같은 학생?</span>` : ''}${r._sameMerged ? ` <span class="tag clickable" data-unsame="${i}" title="이름이 다른 신청서를 같은 학생으로 합침 (눌러서 취소)">합침</span>` : ''}${r._sibs ? ` <span class="tag" title="같은 연락처: ${esc(r._sibs.join(', '))}">형제</span>` : ''}</td>`
    : c === '학교' && !r._origSchool && r._wd && schoolMismatch(r[c], extLevel(r)) ? `<td>${esc(r[c])} <span class="tag warn-tag" title="퇴원 당시 학교입니다. 지금 학년(${esc(extGradeKey(r))})과 학교급이 달라 진학한 학교 확인이 필요합니다">학교 확인</span></td>`
    : c === '학교' && r._origSchool ? `<td>${esc(r[c])} <span class="tag auto" title="원래 학교: ${esc(r._origSchool)} → 신청서(${esc(r._schoolFrom)}) 기준으로 자동 갱신">갱신</span></td>`
    : `<td>${esc(r[c])}</td>`;
  $('#eTable').innerHTML = allViewCols().length > 2 ? `<thead><tr><th></th>${cols.map(c=>`<th class="sortable" data-sort="${esc(c)}" title="클릭해서 정렬">${esc(colLabel(c))}${arrow(c)}</th>`).join('')}</tr></thead><tbody>`
    + extView.map((r,i)=>{ const ph = rowPhone(r);
        return `<tr><td><button class="btn sm" data-edit="${i}">수정</button> ${ph?`<button class="btn sm" data-optout="${esc(ph)}" data-oname="${esc(r['이름']||'')}">수신거부</button>`:''}${r._edited?' <span class="tag auto">수정됨</span>':''} <button class="btn sm" data-hist="${i}" title="이 연락처의 모든 기록">기록</button></td>${cols.map(c => td(r, c, i)).join('')}</tr>`; }).join('') + '</tbody>' : '';
}
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.grade != null) { el.checked ? gradeOff.delete(el.dataset.grade) : gradeOff.add(el.dataset.grade); el.parentElement.classList.toggle('on', el.checked); renderExternalResult(); }
  else if (el.dataset.region != null) { regionIsDefault = false; el.checked ? regionSel.add(el.dataset.region) : regionSel.delete(el.dataset.region); renderExternal(); }
  else if (el.dataset.sido != null) { regionIsDefault = false; document.querySelectorAll('[data-region]').forEach(c => { if (c.dataset.region===el.dataset.sido || c.dataset.region.startsWith(el.dataset.sido+' ')) el.checked ? regionSel.add(c.dataset.region) : regionSel.delete(c.dataset.region); }); renderExternal(); }
  else if (el.name === 'rMode') { regionIsDefault = false; renderExternal(); }
  else if (el.id === 'eDedupe' || el.id === 'eSource') renderExternalResult();
});
let searchTimer;
$('#eSearch').addEventListener('input', e => { e.stopPropagation(); clearTimeout(searchTimer); searchTimer = setTimeout(renderExternalResult, 250); });
$('#ePresets').addEventListener('click', e => {
  const name = e.target.dataset && e.target.dataset.preset; if (!name) return;
  const present = new Set(EXT_ALL.map(r=>r._region));
  const have = REGION_PRESETS[name].filter(k => present.has(k));
  const on = have.every(k => regionSel.has(k));
  regionIsDefault = false;
  have.forEach(k => on ? regionSel.delete(k) : regionSel.add(k));
  if (!on && rMode()==='all') document.querySelector('input[name=rMode][value=include]').checked = true;
  renderExternal();
});
$('#eTable').addEventListener('click', e => {
  const th = e.target.closest('th[data-sort]');
  if (th) { const c = th.dataset.sort; extSort = !extSort || extSort.col !== c ? {col:c, dir:1} : extSort.dir > 0 ? {col:c, dir:-1} : null; return renderExternalResult(); }
  if (e.target.dataset && e.target.dataset.edit != null) return openExtEdit(extView[+e.target.dataset.edit]);
  if (e.target.dataset && e.target.dataset.hist != null) return showHistory(extView[+e.target.dataset.hist]);
  if (e.target.dataset && e.target.dataset.same != null) return decideSame(extView[+e.target.dataset.same]);
  if (e.target.dataset && e.target.dataset.unsame != null) return undoSame(extView[+e.target.dataset.unsame]);
  const ph = e.target.dataset && e.target.dataset.optout; if (!ph) return;
  addOptOut([{phone:ph, name:e.target.dataset.oname}], '외부생 DB에서 등록');
});
/* ---------- 외부생 수정 ---------- */
const field = (k, label, v, ph='') => `<label class="ef"><span>${esc(label)}</span><input data-ef="${esc(k)}" value="${esc(v ?? '')}" placeholder="${esc(ph)}"></label>`;
const gradeNow = r => { const k = extGradeKey(r); return k === '미분류' ? '' : k; };
function readGradeInput(v, before){
  if (v === before) return {same:true};
  if (!v) return {lv:null};
  const lv = parseGrade(v);
  if (lv == null) { alert('학년을 인식할 수 없습니다. 예) 초3, 중1, 고2, 예비중1, 20세'); return null; }
  return {lv, text:v};
}
function openExtEdit(r){
  if (!r) return;
  if (r._wdOnly) return openWithdrawnEdit(r._wd);
  const efv = () => Object.fromEntries([...document.querySelectorAll('[data-ef]')].map(i => [i.dataset.ef, i.value.trim()]));
  if (r._lead) {      // 설명회 신청자: 웹 보정값만
    const id = leadId(r), e = S.leadEdits[id] || {}, g0 = gradeNow(r);
    const regions = uniq(EXT_ALL.map(x => x._region)).sort(ko);
    modal(`<h3>신청자 수정</h3>
      <p class="muted">${esc(r['이름'])} · ${esc(r['학부모 연락처'])} · ${esc(r['설명회'])}<br>구글시트 원본은 바뀌지 않고 <b>이 웹페이지에서만</b> 적용됩니다. 동기화가 돌아도 유지됩니다.</p>
      <div class="efgrid">${field('grade','현재 학년', g0, '예) 중2')}${field('school','학교', r['학교'])}
        ${field('phone','학부모 연락처', r['학부모 연락처'], '010-1234-5678')}
        <label class="ef"><span>지역</span><input data-ef="region" list="leadRegions" value="${esc(e.region || '')}" placeholder="${esc(r._rg ? r._region + ' (학교로 추정됨)' : '예) 서울 서초구')}"></label>
        ${field('memo','메모', r['메모'])}</div>
      <datalist id="leadRegions">${regions.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <div class="row" style="justify-content:space-between;margin-top:16px">
        <div>${S.leadEdits[id] ? '<button class="btn danger" id="efReset">수정 내용 지우기 (원래대로)</button>' : ''}</div>
        <div class="row"><button class="btn" onclick="closeModal()">취소</button><button class="btn primary" id="efSave">저장</button></div>
      </div>`);
    $('#efSave').onclick = async () => {
      const v = efv(), g = readGradeInput(v.grade, g0); if (!g) return;
      const region = v.region ? parseRegion(v.region) : '';
      if (v.region && !region) return alert('지역을 인식할 수 없습니다. 예) 서울 서초구, 경기 과천시');
      // 연락처: 구글시트 원래 번호와 다를 때만 보정값으로 저장
      const ph = digits(v.phone);
      if (!/^0\d{8,10}$/.test(ph)) return alert('학부모 연락처를 정확히 입력해 주세요. 예) 010-1234-5678');
      const origPh = r._origPh || r._ph;
      if (ph !== rowPhone(r)) {
        const dup = EXT_ALL.find(x => x !== r && norm(x['이름']) === norm(r['이름']) && rowPhone(x) === ph);
        if (dup && !confirm(`${r['이름']} (${fmtPhone(ph)}) 학생이 이미 외부생 DB에 있습니다.\n그래도 이 번호로 바꿀까요? (같은 학생이면 두 줄이 하나로 합쳐집니다)`)) return;
        if (S.optOut[ph] && !confirm(`${fmtPhone(ph)} 은(는) 수신거부 번호입니다. 바꾸면 다운로드에서 제외됩니다. 계속할까요?`)) return;
      }
      const data = {...e, school: v.school, memo: v.memo, region, by: ME||'', at: today()};
      if (ph !== origPh) data.phone = fmtPhone(ph); else delete data.phone;
      if (!g.same) { if (g.text) Object.assign(data, {grade:g.text, _lv:g.lv, _yr:CUR_YEAR}); else { delete data.grade; delete data._lv; delete data._yr; } }
      await run('저장 중…', () => Store.saveLeadEdit(id, data));
      S.leadEdits[id] = data; log('설명회 신청자 수정', '', r['이름']); closeModal(); rebuildExt(); renderExternal();
    };
    if ($('#efReset')) $('#efReset').onclick = async () => {
      if (!confirm('웹에서 수정한 내용을 지우고 구글시트 원래 값으로 되돌릴까요?')) return;
      await run('되돌리는 중…', () => Store.removeLeadEdit(id));
      delete S.leadEdits[id]; closeModal(); rebuildExt(); renderExternal();
    };
    return;
  }
  // 업로드한 외부생: 모든 열 수정 + 삭제
  const base = r._base || r, g0 = gradeNow(base);
  if (!base._chunk) return alert('방금 업로드한 데이터입니다. 새로고침 후 다시 시도해 주세요.');
  const std = ['이름','학교','학부모 연락처','시도','시군구','동','주소','메모'];
  const extra = S.external.cols.filter(c => !std.includes(c) && c !== '학년' && !DROP_COLS.has(c));
  modal(`<h3>외부생 정보 수정</h3>
    <p class="muted">${esc(base['이름'])}${base['ID'] ? ' · ID ' + esc(base['ID']) : ''}${r['설명회'] ? ' · 설명회: ' + esc(r['설명회']) : ''}</p>
    <div class="efgrid">${field('이름','이름', base['이름'])}${field('__grade','현재 학년', g0, '예) 중2')}${std.slice(1).map(c => field(c, c, c === '학교' ? r['학교'] : base[c])).join('')}${extra.map(c => field(c, c, base[c])).join('')}</div>
    <div class="row" style="justify-content:space-between;margin-top:16px">
      <button class="btn danger" id="efDel">이 학생 DB에서 삭제</button>
      <div class="row"><button class="btn" onclick="closeModal()">취소</button><button class="btn primary" id="efSave">저장</button></div>
    </div>`);
  $('#efSave').onclick = async () => {
    const v = efv(), g = readGradeInput(v.__grade, g0); if (!g) return;
    if (!v['이름']) return alert('이름은 비울 수 없습니다.');
    const next = {...base}; delete next._chunk; if (next._rg) { delete next._rg; next._region = ''; }
    Object.entries(v).forEach(([k, x]) => { if (k === '__grade') return; if (x) next[k] = x; else delete next[k]; });
    if (next['학부모 연락처']) next['학부모 연락처'] = fmtPhone(next['학부모 연락처']);
    next._ph = digits(next['학부모 연락처']);
    if (!g.same) { if (g.text) { next['학년'] = g.text; next._lv = g.lv; next._yr = CUR_YEAR; } else { delete next['학년']; next._lv = null; } }
    next._region = regionOf(next);
    next._edited = today();
    await run('저장 중…', () => Store.patchExternalRow(base._chunk, base, next));
    const i = S.external.rows.indexOf(base); S.external.rows[i] = {...next, _chunk: base._chunk};
    log('외부생 수정', '', next['이름']); closeModal(); rebuildExt(); renderExternal();
  };
  $('#efDel').onclick = async () => {
    if (!confirm(`${base['이름']} 학생을 외부생 DB에서 삭제할까요? 되돌릴 수 없습니다.`)) return;
    await run('삭제 중…', () => Store.patchExternalRow(base._chunk, base, null));
    S.external.rows.splice(S.external.rows.indexOf(base), 1);
    log('외부생 삭제', '', base['이름']); closeModal(); rebuildExt(); renderExternal();
  };
}
/* ---------- 외부생 직접 입력 ---------- */
async function openExtAdd(keep){
  await ensureExternal();
  const regions = uniq(EXT_ALL.map(r => r._region)).sort(ko);
  modal(`<h3>외부생 직접 입력</h3>
    <div class="efgrid">
      ${field('이름','이름 *', '')}${field('학부모 연락처','학부모 연락처 *', '', '010-1234-5678')}
      ${field('학교','학교', keep?.school || '')}${field('__grade','현재 학년', keep?.grade || '', '예) 초5, 중2, 예비중1')}
      <label class="ef"><span>지역</span><input data-ef="__region" list="addRegions" value="${esc(keep?.region || '')}" placeholder="예) 서울 서초구"></label>
      ${field('메모','메모', '')}
    </div>
    <datalist id="addRegions">${regions.map(r => `<option value="${esc(r)}">`).join('')}</datalist>
    <p class="muted" id="addMsg" style="min-height:18px"></p>
    <div class="row" style="justify-content:flex-end"><button class="btn" onclick="closeModal()">닫기</button>
      <button class="btn" id="addMore">저장 후 계속 입력</button><button class="btn primary" id="addSave">저장</button></div>`);
  document.querySelector('[data-ef="이름"]').focus();
  const save = async more => {
    const v = Object.fromEntries([...document.querySelectorAll('[data-ef]')].map(i => [i.dataset.ef, i.value.trim()]));
    const ph = digits(v['학부모 연락처']);
    if (!v['이름']) return alert('이름을 입력해 주세요.');
    if (!/^0\d{8,10}$/.test(ph)) return alert('학부모 연락처를 정확히 입력해 주세요. 예) 010-1234-5678');
    const lv = v.__grade ? parseGrade(v.__grade) : null;
    if (v.__grade && lv == null) return alert('학년을 인식할 수 없습니다. 예) 초3, 중1, 고2, 예비중1, 20세');
    const region = v.__region ? parseRegion(v.__region) : '';
    if (v.__region && !region) return alert('지역을 인식할 수 없습니다. 예) 서울 서초구, 경기 과천시');
    const dup = EXT_ALL.find(r => norm(r['이름']) === norm(v['이름']) && rowPhone(r) === ph);
    if (dup && !confirm(`${v['이름']} (${fmtPhone(ph)}) 학생이 이미 외부생 DB에 있습니다.\n그래도 추가할까요? (기존 학생을 고치려면 취소 후 검색 → [수정])`)) return;
    if (S.optOut[ph] && !confirm(`${fmtPhone(ph)} 은(는) 수신거부 번호입니다. 추가해도 다운로드에서는 제외됩니다. 추가할까요?`)) return;
    const [sd, gu] = region.split(' ');
    const row = { '이름': v['이름'], '학부모 연락처': fmtPhone(ph), '상태': '직접 입력' };
    if (v['학교']) row['학교'] = v['학교'];
    if (v.__grade) row['학년'] = v.__grade;
    if (gu) { row['시도'] = sd; row['시군구'] = gu; }
    if (v['메모']) row['메모'] = v['메모'];
    Object.assign(row, { _ph: ph, _lv: lv, _yr: CUR_YEAR, _region: region, _src: '직접 입력', _key: norm(v['이름']) + '|' + ph + (dup ? '|' + Date.now() : ''), _edited: today() });
    const cols = [...S.external.cols];
    Object.keys(row).filter(k => !k.startsWith('_') && !cols.includes(k)).forEach(k => cols.push(k));
    cols.sort((a,b) => { const ia = EXT_ORDER.indexOf(a), ib = EXT_ORDER.indexOf(b); return (ia<0?99:ia) - (ib<0?99:ib); });
    const chunk = await run('저장 중…', () => Store.addExternalRow(cols, row));
    S.external.cols = cols; S.external.rows.push({...row, _chunk: chunk});
    log('외부생 직접 입력', '', `${row['이름']} ${row['학부모 연락처']}`);
    rebuildExt(); renderExternal();
    if (more) { await openExtAdd({school: v['학교'], grade: v.__grade, region: v.__region}); $('#addMsg').textContent = `✓ ${row['이름']} 저장됨. 다음 학생을 입력하세요. (학교·학년·지역은 그대로 둠)`; }
    else { closeModal(); alert(`${row['이름']} 학생을 외부생 DB에 추가했습니다.`); }
  };
  $('#addSave').onclick = () => save(false);
  $('#addMore').onclick = () => save(true);
  document.querySelectorAll('#modal [data-ef]').forEach(i => i.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); save(true); } });   // Enter = 저장 후 계속 입력
}

function gradeAll(on){ document.querySelectorAll('[data-grade]').forEach(c => on ? gradeOff.delete(c.dataset.grade) : gradeOff.add(c.dataset.grade)); renderExternal(); }
function gradeBand(p){ document.querySelectorAll('[data-grade]').forEach(c => c.dataset.grade.startsWith(p) ? gradeOff.delete(c.dataset.grade) : gradeOff.add(c.dataset.grade)); renderExternal(); }
function downloadExternal(){
  const list = filteredExternal();
  if (!list.length) return alert('조건에 맞는 DB가 없습니다.');
  const cols = viewCols();
  if (!cols.length) return alert('표시할 열을 하나 이상 선택해 주세요.');
  const aoa = [cols.map(c => c === VCOL_REGION ? '지역' : colLabel(c))];
  sortExt(list).forEach(r => aoa.push(cols.map(c => cellVal(r, c))));
  const boxes = [...document.querySelectorAll('[data-grade]')], gSel = boxes.filter(c=>c.checked).map(c=>c.dataset.grade);
  const tag = gSel.length === boxes.length ? '전체학년' : gSel.slice(0,4).join(',') + (gSel.length>4?'외':'');
  writeXlsx(aoa, '외부생DB', `외부생DB_${tag}_${ymd()}_${list.length}건.xlsx`, cols.map(c => c === '주소' ? 50 : c === VCOL_REGION ? 18 : c === VCOL_GRADE ? 10 : 14));
}

/* ================= 수신거부 ================= */
// 문자 수신거부를 요청한 연락처. 외부생·퇴원생 다운로드에서 항상 제외되며, DB를 다시 올려도 유지됨
const isOptOut = phone => { const d = digits(phone); return !!(d && S.optOut[d]); };
const optBadge = r => (isOptOut(r.parentPhone) || isOptOut(r.studentPhone)) ? ' <span class="tag optout">수신거부</span>' : '';
async function addOptOut(entries, memo){
  const list = entries.map(x => ({...x, d: digits(x.phone)})).filter(x => /^0\d{8,10}$/.test(x.d));
  if (!list.length) return alert('올바른 전화번호가 없습니다.');
  const fresh = list.filter(x => !S.optOut[x.d]);
  if (!fresh.length) return alert('이미 수신거부로 등록된 번호입니다.');
  const names = fresh.map(x => x.name ? `${x.name}(${fmtPhone(x.d)})` : fmtPhone(x.d));
  if (!confirm(`수신거부로 등록할까요? (${fresh.length}건)\n\n${names.slice(0,15).join('\n')}${names.length>15?'\n…':''}\n\n등록하면 외부생·퇴원생 다운로드에서 자동으로 제외됩니다.`)) return;
  const at = today(), items = fresh.map(x => ({phone: fmtPhone(x.d), name: x.name||'', memo: memo||'', at, by: ME||''}));
  await run('수신거부 저장 중…', () => Store.addOptOut(items));
  items.forEach(x => S.optOut[digits(x.phone)] = x);
  log('수신거부 등록', '', names.join(', ').slice(0,200));
  renderOptOut(); if (extLoaded) renderExternal(); renderActive(); renderWithdrawn();
}
async function addOptOutFromForm(){
  const nums = $('#oPhones').value.split(/[\n,;\/]+/).map(s=>s.trim()).filter(Boolean);
  if (!nums.length) return alert('전화번호를 입력해 주세요.');
  const bad = nums.filter(n => !/^0\d{8,10}$/.test(digits(n)));
  if (bad.length && !confirm(`전화번호 형식이 아닌 ${bad.length}건은 건너뜁니다:\n${bad.slice(0,10).join(', ')}\n\n계속할까요?`)) return;
  const n = Object.keys(S.optOut).length;
  await addOptOut(nums.map(p => ({phone:p, name: nums.length===1 ? $('#oName').value.trim() : ''})), $('#oMemo').value.trim());
  if (Object.keys(S.optOut).length > n) { $('#oPhones').value = ''; $('#oName').value = ''; $('#oMemo').value = ''; }
}
// 이 번호가 DB 어디에 있는지 (등록 전 확인용)
function optOutMatches(d){
  const hits = [];
  Object.values(S.active).forEach(r => { if (digits(r.parentPhone)===d || digits(r.studentPhone)===d) hits.push(`재원 ${r.name}`); });
  Object.values(S.withdrawn).forEach(r => { if (digits(r.parentPhone)===d || digits(r.studentPhone)===d) hits.push(`퇴원 ${r.name}`); });
  if (extLoaded) EXT_ALL.forEach(r => { if (rowPhone(r)===d) hits.push(`외부 ${r['이름']||''}`); });
  return hits;
}
function renderOptOut(){
  const q = $('#oSearch').value.trim(), qd = digits(q);
  const all = Object.values(S.optOut).sort((a,b)=>ko(b.at,a.at) || ko(a.phone,b.phone));
  const list = all.filter(x => !q || (qd && digits(x.phone).includes(qd)) || [x.name,x.memo].some(v=>String(v||'').includes(q)));
  $('#oCount').textContent = `${all.length}건 등록 · ${list.length}건 표시`;
  $('#oTable').innerHTML = `<thead><tr><th>연락처</th><th>이름</th><th>메모</th><th>DB에 있는 학생</th><th>등록일</th><th>등록자</th><th></th></tr></thead><tbody>`
    + (list.length ? list.map(x => { const hits = optOutMatches(digits(x.phone));
        return `<tr><td><b>${esc(x.phone)}</b></td><td>${esc(x.name)}</td><td>${esc(x.memo)}</td><td class="muted">${esc(hits.slice(0,5).join(', '))}${hits.length>5?` 외 ${hits.length-5}`:''}</td><td>${esc(x.at)}</td><td class="muted">${esc(x.by)}</td><td><button class="btn sm danger" data-unopt="${esc(digits(x.phone))}">해제</button></td></tr>`; }).join('')
       : `<tr><td colspan="7" class="muted" style="text-align:center;padding:30px">${all.length?'검색 결과가 없습니다.':'등록된 수신거부 번호가 없습니다.'}</td></tr>`) + '</tbody>';
}
$('#oSearch').addEventListener('input', e => { e.stopPropagation(); renderOptOut(); });
$('#oTable').addEventListener('click', async e => {
  const d = e.target.dataset && e.target.dataset.unopt; if (!d) return;
  const x = S.optOut[d]; if (!x) return;
  if (!confirm(`${x.phone} ${x.name||''} 의 수신거부를 해제할까요?\n해제하면 다시 다운로드 대상에 포함됩니다.`)) return;
  await run('해제 중…', () => Store.removeOptOut(d));
  delete S.optOut[d]; log('수신거부 해제', '', x.phone);
  renderOptOut(); if (extLoaded) renderExternal(); renderActive(); renderWithdrawn();
});
function exportOptOut(){
  const all = Object.values(S.optOut);
  if (!all.length) return alert('등록된 수신거부 번호가 없습니다.');
  const aoa = [['연락처','이름','메모','등록일','등록자']];
  all.forEach(x => aoa.push([x.phone, x.name, x.memo, x.at, x.by]));
  writeXlsx(aoa, '수신거부', `수신거부_${ymd()}_${all.length}건.xlsx`, [16,10,30,12,24]);
}

/* ================= 백업 / 복원 ================= */
async function backup(){
  await ensureExternal();
  S.lastBackup = new Date().toLocaleString('ko-KR');
  const {active, withdrawn, optOut, leadEdits, settings, lastRoster, lastBackup} = S;
  const external = {cols: S.external.cols, rows: S.external.rows.map(({_chunk, ...r}) => r)};
  const blob = new Blob([JSON.stringify({active, withdrawn, external, optOut, leadEdits, settings, lastRoster, lastBackup})], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `학생DB_백업_${ymd()}.json`; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
  Store.saveMeta({lastBackup:S.lastBackup}).catch(console.error);
  renderBackup();
}
async function restore(file){
  let d; try { d = JSON.parse(await file.text()); } catch(e){ return alert('백업 파일 형식이 올바르지 않습니다.'); }
  if (!d || !d.active || !d.withdrawn) return alert('학생 DB 백업 파일이 아닙니다.');
  if (!confirm(`백업 파일을 불러오면 Firebase에 저장된 현재 데이터가 모두 교체됩니다.\n\n백업 내용: 재원생 ${Object.keys(d.active).length}명 · 퇴원생 ${Object.keys(d.withdrawn).length}명 · 외부생 ${(d.external?.rows||[]).length}건\n\n계속할까요?`)) return;
  await run('백업 복원 중…', () => Store.replaceAll(d));
  extLoaded = false;
  log('백업 복원', file.name, '');
  await loadAll();
}
function renderBackup(){
  $('#lastBackup').textContent = S.lastBackup ? `마지막 백업: ${S.lastBackup}` : '아직 백업한 적이 없습니다.';
  $('#extPromote').checked = !!S.settings.extPromote;
  $('#curYearLbl').textContent = CUR_YEAR + '학년도 (3월 1일에 다음 학년도로 바뀜)';
  $('#logList').innerHTML = S.logs.length ? S.logs.slice(0,200).map(l=>`<li>${esc(l.at)} · <b>${esc(l.type)}</b> ${esc(l.file)} ${l.summary?'— '+esc(l.summary):''} <span class="muted">${esc(l.by||'')}</span></li>`).join('') : '<li class="muted">이력이 없습니다.</li>';
}
$('#extPromote').addEventListener('change', async e => {
  e.stopPropagation(); S.settings.extPromote = e.target.checked; renderExternal();
  await run('설정 저장 중…', () => Store.saveMeta({settings:S.settings}));
});

/* ================= 접근 권한 관리 ================= */
async function renderUsers(){
  try {
    const users = await Store.listUsers();
    $('#initPw').textContent = Store.initialPassword;
    $('#userList').innerHTML = users.map(u => `<li><b>${esc(u.email)}</b> ${esc(u.name||'')} ${u.mustChange ? '<span class="tag" style="color:var(--warn)">초기 비밀번호 미변경</span>' : ''}
      ${u.email===ME ? '<span class="muted">(나)</span>' : `<button class="btn sm" data-resetuser="${esc(u.email)}">비밀번호 재설정 메일</button> <button class="btn sm danger" data-rmuser="${esc(u.email)}">삭제</button>`}</li>`).join('');
  } catch(e){ $('#userList').innerHTML = `<li class="muted">목록을 불러오지 못했습니다: ${esc(e.message)}</li>`; }
}
async function addUser(){
  const email = $('#newUserEmail').value.trim().toLowerCase(), name = $('#newUserName').value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return alert('이메일 주소를 정확히 입력해 주세요.');
  const r = await run('계정 만드는 중…', () => Store.addUser(email, name));
  $('#newUserEmail').value = ''; $('#newUserName').value = '';
  log('접근 권한 추가', '', email); renderUsers();
  alert(r.created ? `${email} 계정을 만들었습니다.\n초기 비밀번호: ${Store.initialPassword}\n(첫 로그인 때 비밀번호를 변경하게 됩니다)`
                  : `${email} 은(는) 이미 로그인 계정이 있어 접근 권한만 추가했습니다.\n기존 비밀번호로 로그인하면 되며, 비밀번호를 모르면 '비밀번호 재설정 메일'을 보내 주세요.`);
}
$('#userList').addEventListener('click', async e => {
  const reset = e.target.dataset && e.target.dataset.resetuser;
  if (reset) {
    if (!confirm(`${reset} 로 비밀번호 재설정 메일을 보낼까요?`)) return;
    await run('메일 보내는 중…', () => Store.sendReset(reset));
    return alert('비밀번호 재설정 메일을 보냈습니다. (메일이 안 보이면 스팸함을 확인해 주세요)');
  }
  const email = e.target.dataset && e.target.dataset.rmuser; if (!email) return;
  if (!confirm(`${email} 계정의 접근 권한을 삭제할까요?\n삭제하면 이 계정으로는 더 이상 학생 DB에 접근할 수 없습니다.`)) return;
  await run('삭제 중…', () => Store.removeUser(email));
  log('접근 권한 삭제', '', email); renderUsers();
});

/* ================= 시작 · 로그인 ================= */
function renderAll(){ if (extLoaded) rebuildExt(); renderActive(); renderWithdrawn(); renderExternal(); renderOptOut(); renderBackup(); }
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('on', x===b));
  document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('on', t.id==='tab-'+b.dataset.tab));
  if (b.dataset.tab === 'backup') renderUsers();
  if (b.dataset.tab === 'external') { if (extLoaded && extDirty) { extDirty = false; rebuildExt(); renderExternal(); } ensureExternal(); }
  if (b.dataset.tab === 'optout') renderOptOut();
});
$('#modalBg').addEventListener('click', e => { if (e.target.id==='modalBg') closeModal(); });
$('#eBaseYear').value = CUR_YEAR;

function showScreen(id){ ['login','pwBox','app'].forEach(k => $('#'+k).classList.toggle('on', k===id)); }
function showLogin(msg){ showScreen('login'); $('#loginMsg').innerHTML = msg || ''; }
const AUTH_ERR = {
  'auth/invalid-credential':'이메일 또는 비밀번호가 올바르지 않습니다.', 'auth/wrong-password':'이메일 또는 비밀번호가 올바르지 않습니다.',
  'auth/user-not-found':'등록되지 않은 이메일입니다.', 'auth/invalid-email':'이메일 형식이 올바르지 않습니다.',
  'auth/too-many-requests':'로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.', 'auth/weak-password':'비밀번호는 6자 이상이어야 합니다.',
  'auth/requires-recent-login':'보안을 위해 다시 로그인한 뒤 변경해 주세요.', 'auth/operation-not-allowed':'Firebase 콘솔에서 이메일/비밀번호 로그인이 아직 켜져 있지 않습니다.',
};
const authMsg = e => AUTH_ERR[e.code] || e.message;

// 비밀번호 변경 화면 (forced: 초기 비밀번호 상태라 변경 전에는 사용 불가)
let pwForced = false;
function showPwChange(forced){
  pwForced = forced;
  $('#pwNotice').innerHTML = forced ? `초기 비밀번호(${esc(Store.initialPassword)})로 로그인했습니다.<br>계속하려면 새 비밀번호로 변경해 주세요.` : '';
  $('#pwCur').style.display = forced ? 'none' : '';
  $('#pwCur').required = !forced;
  $('#pwCancel').textContent = forced ? '로그아웃' : '취소';
  ['#pwCur','#pwNew','#pwNew2'].forEach(s => $(s).value = ''); $('#pwMsg').textContent = '';
  showScreen('pwBox');
}
async function enterApp(){
  showScreen('app');
  if (!S._loaded) { S._loaded = true; await loadAll(); }
}
function startApp(){
  $('#loginForm').onsubmit = async e => {
    e.preventDefault(); $('#loginMsg').textContent = '로그인 중…';
    try { await Store.signIn($('#loginEmail').value, $('#loginPw').value); $('#loginPw').value = ''; }
    catch(err){ $('#loginMsg').textContent = authMsg(err); }
  };
  $('#resetBtn').onclick = async () => {
    const email = $('#loginEmail').value.trim();
    if (!email) return $('#loginMsg').textContent = '이메일을 먼저 입력한 뒤 눌러 주세요.';
    try { await Store.sendReset(email); $('#loginMsg').textContent = `${email} 로 비밀번호 재설정 메일을 보냈습니다. (스팸함도 확인해 주세요)`; }
    catch(err){ $('#loginMsg').textContent = authMsg(err); }
  };
  $('#pwForm').onsubmit = async e => {
    e.preventDefault();
    const cur = pwForced ? '' : $('#pwCur').value, pw = $('#pwNew').value;
    if (pw.length < 6) return $('#pwMsg').textContent = '새 비밀번호는 6자 이상이어야 합니다.';
    if (pw !== $('#pwNew2').value) return $('#pwMsg').textContent = '새 비밀번호가 서로 다릅니다.';
    if (pw === Store.initialPassword) return $('#pwMsg').textContent = '초기 비밀번호와 다른 비밀번호를 입력해 주세요.';
    $('#pwMsg').textContent = '변경 중…';
    try { await Store.changePassword(cur, pw); alert('비밀번호를 변경했습니다.'); await enterApp(); }
    catch(err){ $('#pwMsg').textContent = authMsg(err); }
  };
  $('#pwCancel').onclick = () => pwForced ? Store.signOut() : showScreen('app');
  $('#pwChangeBtn').onclick = () => showPwChange(false);
  $('#logoutBtn').onclick = () => Store.signOut();
  $('#refreshBtn').onclick = () => loadAll();
  Store.onAuth(async user => {
    if (!user) { ME = null; S._loaded = false; return showLogin($('#loginMsg').innerHTML); }
    const email = (user.email || '').toLowerCase();
    const profile = await Store.getProfile(email);
    if (!profile) {
      await Store.signOut();
      return showLogin(`<b>${esc(email)}</b> 계정은 접근 권한이 없습니다.<br>관리자에게 등록을 요청해 주세요.`);
    }
    ME = email; $('#meEmail').textContent = email; $('#loginMsg').textContent = '';
    if (profile.mustChange) return showPwChange(true);
    await enterApp();
  });
}
if (window.Store) startApp(); else window.addEventListener('store-ready', startApp);
window.addEventListener('store-error', e => { $('#loginBtn').disabled = true; showLogin(esc(e.detail)); });
setTimeout(() => { if (!window.Store && !$('#loginMsg').textContent) showLogin('Firebase에 연결하지 못했습니다. 인터넷 연결 또는 firebase-config.js 설정을 확인해 주세요.'); }, 8000);
