const { build } = require('./fixtures');
const results = [];
function check(id, title, pass, detail) { results.push({ id, title, pass, detail }); console.log((pass ? 'PASS' : 'FAIL') + '  ' + id + '  ' + title + (detail ? '\n        -> ' + detail : '')); }
const dir = process.env.GASDIR || undefined;
const F = () => build(dir ? { dir } : {});

// ---------- T1: Owner dashboard KPIs required by blueprint 8.6 ----------
{
  const f = F();
  const o = f.call('adminOverview_', f.tok.owner);
  const need = ['active_enrollments', 'revenue_this_month', 'outstanding_payments', 'upcoming_sessions'];
  const missing = need.filter(k => !(k in o));
  check('T1', 'Owner overview exposes KPIs + upcoming_sessions that the UI reads', missing.length === 0, missing.length ? 'missing keys: ' + missing.join(', ') : '');
}

// ---------- T2: Expense date filters ----------
{
  const f = F();
  const add = (d, a) => f.call('adminSaveExpense_', f.tok.owner, { date: d, category: 'Rent', description: 'x', amount: a, payment_method: 'CASH' });
  add('2026-11-02', 100); add('2026-11-10', 200); add('2026-12-01', 400);
  const r = f.call('adminExpenses_', f.tok.owner, { from: '2026-11-01', to: '2026-11-30' });
  check('T2a', 'adminExpenses_ filters by date range (expect 2 rows in Nov)', r.length === 2, 'got ' + r.length + ' rows');
  const rep = f.call('buildCognioraReport_', 'expenses', { from: '2026-11-01', to: '2026-11-30' });
  check('T2b', 'Expense report honours from/to (expect 2 rows)', rep.rows.length === 2, 'got ' + rep.rows.length);
  const fs = f.call('buildCognioraReport_', 'financial_summary', { from: '2026-11-01', to: '2026-11-30' });
  const exp = fs.rows.find(x => x[0] === 'Operating expenses');
  check('T2c', 'Financial summary sums Nov expenses = 300', exp && exp[1] === 300, 'got ' + (exp && exp[1]));
}

// ---------- T3: Payment approval / credit grant ----------
{
  const f = F(); const now = f.R('now_()');
  f.mk('Data_Invoice', { ID_Invoice: 'INV1', Invoice_Number: 'CGN-INV-1', ID_Enrollment: 'ENR1', Billing_Month: '2026-11', Nominal: 250000, Due_Date: '2026-11-05', Status: 'PENDING', Created_At: now, Updated_At: now, Harga_Asli: 250000 });
  const pay = id => f.mk('Data_Payment', { ID_Payment: id, ID_Invoice: 'INV1', ID_Enrollment: 'ENR1', Nominal: 250000, Payment_Method: 'BANK_TRANSFER', Proof_Drive_File_ID: 'F', Submitted_At: now, Status: 'PENDING', Approved_By: '', Approved_At: '', Rejection_Reason: '' });
  pay('PAY1'); pay('PAY2');
  f.call('adminApprovePayment_', f.tok.owner, 'PAY1');
  const b1 = f.call('packageCreditBalance_', 'ENR1');
  check('T3a', 'Approve grants credits once (8)', b1 === 8, 'balance ' + b1);
  const again = f.try('adminApprovePayment_', f.tok.owner, 'PAY1');
  const b2 = f.call('packageCreditBalance_', 'ENR1');
  check('T3b', 'Re-approving same payment stays idempotent', b2 === 8, 'balance ' + b2);
  const second = f.try('adminApprovePayment_', f.tok.owner, 'PAY2');
  const b3 = f.call('packageCreditBalance_', 'ENR1');
  check('T3c', 'A 2nd payment on an already-PAID invoice must not grant credits again', b3 === 8, 'balance ' + b3 + ' (second approve ' + (second.ok ? 'accepted' : 'blocked: ' + second.msg) + ')');
  // reject after approval
  const f2 = F(); const n2 = f2.R('now_()');
  f2.mk('Data_Invoice', { ID_Invoice: 'INV1', Invoice_Number: 'CGN-INV-1', ID_Enrollment: 'ENR1', Billing_Month: '2026-11', Nominal: 250000, Due_Date: '2026-11-05', Status: 'PENDING', Created_At: n2, Updated_At: n2, Harga_Asli: 250000 });
  f2.mk('Data_Payment', { ID_Payment: 'PAYX', ID_Invoice: 'INV1', ID_Enrollment: 'ENR1', Nominal: 250000, Payment_Method: 'BANK_TRANSFER', Proof_Drive_File_ID: 'F', Submitted_At: n2, Status: 'PENDING', Approved_By: '', Approved_At: '', Rejection_Reason: '' });
  f2.call('adminApprovePayment_', f2.tok.owner, 'PAYX');
  const rj = f2.try('adminRejectPayment_', f2.tok.owner, 'PAYX', 'salah');
  const bal = f2.call('packageCreditBalance_', 'ENR1');
  check('T3d', 'Rejecting an APPROVED payment reverses the granted credits (ledger reversal) or is blocked', bal === 0 || !rj.ok, 'reject ' + (rj.ok ? 'accepted' : 'blocked') + ', balance ' + bal);
}

// ---------- T4: attendance -> ledger ----------
{
  const f = F();
  f.call('addPackageCreditLedger_', { enrollment_id: 'ENR1', package_id: 'PKG1', transaction_type: 'PURCHASE', credit_change: 8, source_key: 'PAYMENT:SEED', created_by: 'T' });
  f.call('tutorSaveAttendance_', f.tok.t1, { schedule_id: 'SCH-A1', records: [{ enrollment_id: 'ENR1', status: 'PRESENT' }] });
  let b = f.call('packageCreditBalance_', 'ENR1');
  check('T4a', 'PRESENT deducts 1 credit', b === 7, 'balance ' + b);
  f.call('tutorSaveAttendance_', f.tok.t1, { schedule_id: 'SCH-A1', records: [{ enrollment_id: 'ENR1', status: 'ABSENT' }] });
  b = f.call('packageCreditBalance_', 'ENR1');
  check('T4b', 'Changing PRESENT->ABSENT (rule: absent not deducted) reverses to 8', b === 8, 'balance ' + b);
  f.call('tutorSaveAttendance_', f.tok.t1, { schedule_id: 'SCH-A1', records: [{ enrollment_id: 'ENR1', status: 'PRESENT' }] });
  f.call('tutorSaveAttendance_', f.tok.t1, { schedule_id: 'SCH-A1', records: [{ enrollment_id: 'ENR1', status: 'PRESENT' }] });
  b = f.call('packageCreditBalance_', 'ENR1');
  check('T4c', 'Repeated PRESENT does not double deduct', b === 7, 'balance ' + b);
  // cancelled session
  f.R('updateObject_("Data_Schedule","ID_Schedule","SCH-A2",{Status:"CANCELLED"})');
  const r = f.try('tutorSaveAttendance_', f.tok.t1, { schedule_id: 'SCH-A2', records: [{ enrollment_id: 'ENR1', status: 'PRESENT' }] });
  b = f.call('packageCreditBalance_', 'ENR1');
  check('T4d', 'Attendance on a CANCELLED session must not deduct credits', b === 7, 'balance ' + b);
  // cancel after attendance recorded
  f.call('tutorSaveAttendance_', f.tok.t1, { schedule_id: 'SCH-A1', records: [{ enrollment_id: 'ENR1', status: 'PRESENT' }] });
  f.call('adminSaveSchedule_', f.tok.owner, { id_schedule: 'SCH-A1', batch_id: 'BAT-A', type: 'GOOGLE_MEET', meet_url: 'https://meet.google.com/abc-defg-hij', title: 'Meet SCH-A1', date: '2026-11-23', start: '19:00', end: '20:00', month: 1, meeting_no: 1, status: 'CANCELLED' });
  b = f.call('packageCreditBalance_', 'ENR1');
  check('T4e', 'Cancelling a session that already consumed credit refunds it', b === 8, 'balance ' + b);
}

// ---------- T5: ledger ordering ----------
{
  const f = F(); const env = f.env;
  const times = ['2026-11-01 10:00:00', '2026-11-02 10:00:00', '2026-11-03 10:00:00'];
  times.forEach((t, i) => f.mk('Package_Credit_Ledger', { ID_Ledger: 'L' + i, ID_Enrollment: 'ENR1', ID_Package: 'PKG1', ID_Schedule: '', Source_Key: 'k' + i, Transaction_Type: 'ADJUSTMENT', Credit_Change: 1, Balance_After: i + 1, Note: 'n' + i, Created_By: 'x', Created_At: t }));
  const s = f.call('studentPackageBalance_', f.tok.s1, {});
  const order = s.transactions.map(x => x.note).join(',');
  check('T5', 'Student ledger history is newest-first', order === 'n2,n1,n0', 'order: ' + order);
}

// ---------- T6: tutor scoping ----------
{
  const f = F();
  const a = f.try('tutorSaveAttendance_', f.tok.t2, { schedule_id: 'SCH-A1', records: [{ enrollment_id: 'ENR1', status: 'PRESENT' }] });
  check('T6a', 'Tutor 2 cannot take attendance in Batch A', !a.ok && a.code === 'AUTH_FORBIDDEN', a.ok ? 'allowed!' : a.code);
  // expired assignment
  f.R('updateObject_("Batch_Tutor_Assignment","ID_Assignment","TAS1",{End_Date:"2026-11-10"})');
  const b = f.try('tutorSaveAttendance_', f.tok.t1, { schedule_id: 'SCH-A1', records: [{ enrollment_id: 'ENR1', status: 'PRESENT' }] });
  check('T6b', 'Assignment with End_Date in the past no longer grants access (blueprint 11.2)', !b.ok, b.ok ? 'still allowed' : b.code);
  // future-dated assignment
  const f2 = F();
  f2.R('updateObject_("Batch_Tutor_Assignment","ID_Assignment","TAS1",{Start_Date:"2027-06-01"})');
  const c = f2.try('tutorSaveAttendance_', f2.tok.t1, { schedule_id: 'SCH-A1', records: [{ enrollment_id: 'ENR1', status: 'PRESENT' }] });
  check('T6c', 'Assignment not yet started (Start_Date in future) does not grant access', !c.ok, c.ok ? 'still allowed' : c.code);
  // deactivated tutor
  const f3 = F();
  f3.call('adminSetTutorStatus_', f3.tok.owner, { tutor_id: 'ADM-T1', status: 'INACTIVE' });
  const d = f3.try('tutorDashboard_', f3.tok.t1);
  check('T6d', 'Deactivated tutor session is rejected', !d.ok, d.ok ? 'still allowed' : d.code);
  // material overwrite
  const f4 = F();
  const m = f4.call('adminSaveMaterial_', f4.tok.owner, { title: 'Owner material', type: 'MODULE' });
  const w = f4.try('tutorSaveMaterial_', f4.tok.t1, { id_material: m.id, title: 'HACKED', type: 'MODULE' });
  const after = f4.R('findOne_("Data_Material","ID_Material","' + m.id + '").Judul');
  check('T6e', "Tutor cannot overwrite a material they did not create", after === 'Owner material', 'title now: ' + after);
  // reassign someone else's batch-material row to own batch
  const bm = f4.call('adminAssignMaterialToBatch_', f4.tok.owner, { material_id: m.id, batch_id: 'BAT-B', month: 1, status: 'ACTIVE' });
  const hij = f4.try('tutorAssignMaterial_', f4.tok.t1, { id_batch_material: bm.id, material_id: m.id, batch_id: 'BAT-A', month: 1 });
  const row = f4.R('findOne_("Batch_Materials","ID_Batch_Material","' + bm.id + '").ID_Batch');
  check('T6f', "Tutor cannot hijack another batch's material mapping via id_batch_material", row === 'BAT-B', 'mapping now points to ' + row);
}

// ---------- T7: enrollment ownership ----------
{
  const f = F();
  const r = f.try('studentSelectEnrollment_', f.tok.s1, { enrollment_id: 'ENR2' });
  check('T7a', "Student cannot select another student's enrollment", !r.ok && r.code === 'AUTH_FORBIDDEN', r.ok ? 'allowed' : r.code);
  const r2 = f.try('studentPackageBalance_', f.tok.s1, { enrollment_id: 'ENR2' });
  const own = r2.ok && r2.v.enrollment_id === 'ENR1';
  check('T7b', "Passing someone else's enrollment_id never exposes their data", own || !r2.ok, r2.ok ? 'returned enrollment ' + r2.v.enrollment_id : r2.code);
}

// ---------- T8: assessment ----------
{
  const f = F();
  const a = f.call('adminSaveAssessment_', f.tok.owner, { title: 'Quiz', type: 'TEST', batch_id: 'BAT-A', duration_minutes: 10, max_attempts: 1, status: 'PUBLISHED', show_score: true });
  f.call('adminSaveAssessmentQuestion_', f.tok.owner, { assessment_id: a.id, question_type: 'MCQ', prompt: 'Q1', options_json: '[{"id":"A","label":"a"},{"id":"B","label":"b"}]', correct_answer_json: '"A"', points: 1, explanation: 'because' });
  f.call('adminSaveAssessmentQuestion_', f.tok.owner, { assessment_id: a.id, question_type: 'ESSAY', prompt: 'Essay', options_json: '[]', points: 2 });
  const st = f.call('studentAssessmentStart_', f.tok.s1, { assessment_id: a.id });
  const leaked = JSON.stringify(st).match(/correct_answer|because|Correct_Answer/);
  check('T8a', 'Start payload contains no answer key/explanation', !leaked, leaked ? 'leaked: ' + leaked[0] : '');
  const q1 = st.questions.find(q => q.prompt === 'Q1');
  f.call('studentAssessmentSaveAnswer_', f.tok.s1, { attempt_id: st.attempt_id, question_id: q1.id, answer: 'A' });
  const sub1 = f.call('studentAssessmentSubmit_', f.tok.s1, { attempt_id: st.attempt_id });
  const sub2 = f.call('studentAssessmentSubmit_', f.tok.s1, { attempt_id: st.attempt_id });
  check('T8b', 'Objective auto-graded; essay -> PENDING_REVIEW', sub1.status === 'PENDING_REVIEW', JSON.stringify(sub1));
  check('T8c', 'Second submit is a no-op (cannot submit twice)', sub2.status === 'PENDING_REVIEW' && f.R('findMany_("Assessment_Attempts","ID_Assessment","' + a.id + '").length') === 1);
  const other = f.try('studentAssessmentSubmit_', f.tok.s2, { attempt_id: st.attempt_id });
  check('T8d', "Another student cannot submit/read someone's attempt", !other.ok && other.code === 'AUTH_FORBIDDEN', other.ok ? 'allowed' : other.code);
  const tOther = f.try('tutorAssessmentAttemptDetail_', f.tok.t2, { attempt_id: st.attempt_id });
  check('T8e', "Tutor of another batch cannot view the attempt", !tOther.ok, tOther.ok ? 'allowed' : tOther.code);
  // show_score off should not leak per-question scores while pending review
  f.R('updateObject_("Data_Assessment","ID_Assessment","' + a.id + '",{Show_Score:false})');
  const res = f.call('studentAssessmentResult_', f.tok.s1, { attempt_id: st.attempt_id });
  const leakScores = (res.answers || []).some(x => x.score !== null);
  check('T8f', 'With Show_Score=false no per-question scores are revealed', !leakScores, leakScores ? 'scores revealed while hidden' : '');
}

// ---------- T9: login / session ----------
{
  const f = F();
  const l = f.try('adminLogin_', { email: 'owner@x.com', password: 'ownerpass1' });
  check('T9a', 'Owner can log in', l.ok);
  const bad = f.try('adminLogin_', { email: 'owner@x.com', password: 'nope' });
  check('T9b', 'Wrong password rejected', !bad.ok);
  const ch = f.try('apiInvoke', 'auth.admin.changePassword', { current_password: 'tutorpass1', new_password: 'newtutorpw1' }, f.tok.t1);
  check('T9c', 'Tutor/Owner can change own password (blueprint 4.2)', ch.ok && ch.v && ch.v.success === true, ch.ok ? JSON.stringify(ch.v).slice(0, 120) : ch.msg);
}

// ---------- T10: report types required by blueprint 14.2 ----------
{
  const f = F();
  const types = ['students', 'attendance', 'skill_progress', 'assessment_results', 'assignments', 'material_completion', 'package_credits', 'tutor_activity', 'invoices', 'payments', 'expenses', 'financial_summary'];
  const supported = types.filter(t => f.try('buildCognioraReport_', t, {}).ok);
  const missing = types.filter(t => !supported.includes(t));
  check('T10', 'Report Center covers assignment, material completion, tutor activity, invoice/piutang reports', missing.length === 0, 'unsupported: ' + missing.join(', '));
  const fs = f.try('buildCognioraReport_', 'financial_summary', {});
  const hasPiutang = fs.ok && fs.v.rows.some(r => /piutang|receivable|outstanding/i.test(String(r[0])));
  check('T10b', 'Financial summary includes receivables (piutang) per blueprint 14.2-K', hasPiutang);
}

// ---------- T11: materi "bisa diakses pada bulan ke-N" ----------
{
  const f = F();
  const mk = (title, um) => f.call('adminSaveMaterial_', f.tok.owner, Object.assign({ title, type: 'MODULE', drive_file_id: 'DRV1' }, um === undefined ? {} : { unlock_month: um }));
  const assign = m => f.call('adminAssignMaterialToBatch_', f.tok.owner, { material_id: m.id, batch_id: 'BAT-A', month: 1, status: 'ACTIVE' });
  const mNone = mk('Tanpa batas'), m1 = mk('Bulan 1', 1), m3 = mk('Bulan 3', 3), m4 = mk('Bulan 4', '4');
  [mNone, m1, m3, m4].forEach(assign);
  const list = () => f.call('studentMaterials_', f.tok.s1, {});
  const by = (rows, t) => rows.find(x => x.title === t);
  let rows = list();
  check('T11a', 'Material without month rule (or month 0/1) is open for a month-1 student', !by(rows, 'Tanpa batas').locked && !by(rows, 'Bulan 1').locked);
  check('T11b', 'Material for Month 3 is locked for a Month-1 student with a clear reason', by(rows, 'Bulan 3').locked && /Month 3/.test(by(rows, 'Bulan 3').lock_reason), by(rows, 'Bulan 3').lock_reason);
  check('T11c', 'Student payload exposes unlock_month (string "4" is normalised to 4)', by(rows, 'Bulan 4').unlock_month === 4);
  f.R('liveEnrollmentProgress_=function(e){return {month:3,meeting:0,meetings_total:0,months_completed:2,months_total:3,completion_status:"IN_PROGRESS"};}');
  rows = list();
  check('T11d', 'Once the student reaches Month 3, Month-3 material opens but Month-4 stays locked', !by(rows, 'Bulan 3').locked && by(rows, 'Bulan 4').locked);
  const bad = f.try('adminSaveMaterial_', f.tok.owner, { title: 'X', type: 'MODULE', unlock_month: -2 });
  const bad2 = f.try('adminSaveMaterial_', f.tok.owner, { title: 'X', type: 'MODULE', unlock_month: 2.5 });
  check('T11e', 'Negative / fractional month values are rejected', !bad.ok && !bad2.ok && bad.code === 'VALIDATION_ERROR', bad.ok ? 'accepted' : bad.code);
  f.call('adminSaveMaterial_', f.tok.owner, { id_material: m3.id, title: 'Bulan 3', type: 'MODULE', drive_file_id: 'DRV1' });
  const kept = f.R('findOne_("Data_Material","ID_Material","' + m3.id + '").Unlock_Month_No');
  check('T11f', 'Re-saving a material without the field keeps its existing month rule', Number(kept) === 3, 'kept ' + kept);
  const tm = f.call('tutorSaveMaterial_', f.tok.t1, { title: 'Tutor mat', type: 'MODULE', drive_file_id: 'DRV2', unlock_month: 2 });
  const tv = f.R('findOne_("Data_Material","ID_Material","' + tm.id + '").Unlock_Month_No');
  check('T11g', 'Tutor material form persists the month rule too', Number(tv) === 2, 'stored ' + tv);
}

// ---------- T12: student change password ----------
{
  const f = F();
  const wrong = f.try('changePassword_', f.tok.s1, { current_password: 'salah', new_password: 'passwordbaru1' });
  const short = f.try('changePassword_', f.tok.s1, { current_password: 'studentpass', new_password: 'abc' });
  check('T12a', 'Wrong current password / too-short new password are rejected', !wrong.ok && !short.ok, (wrong.code || 'accepted') + ' / ' + (short.code || 'accepted'));
  const ok = f.try('changePassword_', f.tok.s1, { current_password: 'studentpass', new_password: 'passwordbaru1' });
  check('T12b', 'Student can change password with correct current password', ok.ok && ok.v.changed === true);
  const login = f.try('studentLogin_', { email: 's1@x.com', password: 'passwordbaru1' });
  const oldLogin = f.try('studentLogin_', { email: 's1@x.com', password: 'studentpass' });
  check('T12c', 'New password works for login and the old one no longer does', login.ok && !oldLogin.ok);
}

// ---------- T13: penyelesaian bulan & status kehadiran (V43) ----------
{
  // Batch A: 4 pertemuan/bulan. Fixture sudah punya M1/P1 dan M1/P2; tambah P3, P4 dan 4 pertemuan Month 2.
  const mkSched = (f, id, month, no, date) => f.mk('Data_Schedule', { ID_Schedule: id, ID_Batch: 'BAT-A', Month_No: month, Meeting_No: no, Tipe: 'GOOGLE_MEET', Judul: 'Meet ' + id, Tanggal: date, Jam_Mulai: '19:00', Jam_Selesai: '20:00', Google_Meet_URL: 'https://meet.google.com/abc-defg-hij', ID_Material: '', Requires_Attendance: true, Status: 'ACTIVE', Created_At: f.R('now_()'), Updated_At: f.R('now_()'), Created_By: 'ADM-OWNER' });
  const setup = per => {
    const f = F();
    f.R('updateObject_("Data_Batch","ID_Batch","BAT-A",{Pertemuan_Per_Bulan:' + per + '})');
    for (let n = 3; n <= per; n++) mkSched(f, 'SCH-A' + n, 1, n, '2026-11-2' + (n % 10));
    for (let n = 1; n <= per; n++) mkSched(f, 'SCH-M2-' + n, 2, n, '2026-12-0' + (n % 10));
    const m = f.call('adminSaveMaterial_', f.tok.owner, { title: 'Bulan 2 mat', type: 'MODULE', drive_file_id: 'D1', unlock_month: 2 });
    f.call('adminAssignMaterialToBatch_', f.tok.owner, { material_id: m.id, batch_id: 'BAT-A', month: 1, status: 'ACTIVE' });
    return f;
  };
  const att = (f, sch, st) => f.call('adminSaveAttendance_', f.tok.owner, { schedule_id: sch, enrollment_id: 'ENR1', status: st });
  const enr = f => f.R('findOne_("Data_Enrollment","ID_Enrollment","ENR1")');
  const mat = f => f.call('studentMaterials_', f.tok.s1, {}).find(x => x.title === 'Bulan 2 mat');

  // 4 pertemuan: hadir, terlambat, tidak hadir, izin -> bulan 1 SELESAI, tanpa menunggu nilai bulanan / persentase hadir
  let f = setup(4);
  check('T13a', 'Month 1 is still locked before all 4 meetings have run', f.call('completedMonths_', enr(f)).length === 0 && mat(f).locked === true);
  ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'].forEach((st, i) => att(f, 'SCH-A' + (i + 1), st));
  const live = f.call('liveEnrollmentProgress_', enr(f));
  check('T13b', '4 meetings recorded (present/late/absent/excused) completes Month 1 and moves student to Month 2', JSON.stringify(f.call('completedMonths_', enr(f))) === '[1]' && live.month === 2, JSON.stringify(live));
  check('T13c', 'Month-2 material (unlock_month=2, assigned as Month 1) opens after Month 1 and is listed under Month 2', mat(f).locked === false && mat(f).month === 2, 'locked=' + mat(f).locked + ' month=' + mat(f).month);

  // Siswa yang absen total tetap lanjut; status tetap ABSENT / EXCUSED, LATE tetap dianggap hadir
  f = setup(4);
  ['ABSENT', 'ABSENT', 'EXCUSED', 'ABSENT'].forEach((st, i) => att(f, 'SCH-A' + (i + 1), st));
  check('T13d', 'A student who was absent/excused for every meeting still completes the month (meeting is not repeated)', JSON.stringify(f.call('completedMonths_', enr(f))) === '[1]');
  const sched = f.call('studentSchedule_', f.tok.s1);
  const st = id => sched.find(x => x.id === id).attendance_status;
  check('T13e', 'Student schedule keeps the real attendance status (ABSENT / EXCUSED), not a rewritten one', st('SCH-A1') === 'ABSENT' && st('SCH-A3') === 'EXCUSED', st('SCH-A1') + '/' + st('SCH-A3'));
  const ov = f.call('studentProgressOverview_', f.tok.s1).months[0];
  check('T13f', 'Progress overview exposes per-month attendance breakdown', ov.attendance.absent === 3 && ov.attendance.excused === 1 && ov.completed === true, JSON.stringify(ov.attendance));

  f = setup(4);
  ['LATE', 'PRESENT', 'LATE', 'PRESENT'].forEach((s2, i) => att(f, 'SCH-A' + (i + 1), s2));
  const ov2 = f.call('studentProgressOverview_', f.tok.s1).months[0];
  check('T13g', 'LATE is reported as a late attendance (counted present), month completes', ov2.attendance.late === 2 && ov2.attendance.present === 2 && ov2.completed === true, JSON.stringify(ov2.attendance));

  // 3 dari 4 pertemuan -> belum selesai
  f = setup(4);
  ['PRESENT', 'PRESENT', 'PRESENT'].forEach((s2, i) => att(f, 'SCH-A' + (i + 1), s2));
  check('T13h', 'Only 3 of 4 meetings run -> Month 1 not completed yet, Month-2 material stays locked', f.call('completedMonths_', enr(f)).length === 0 && mat(f).locked === true);

  // Batch 8 pertemuan/bulan
  f = setup(8);
  for (let n = 1; n <= 7; n++) att(f, 'SCH-A' + n, n % 2 ? 'PRESENT' : 'ABSENT');
  const before = f.call('completedMonths_', enr(f)).length;
  att(f, 'SCH-A8', 'LATE');
  check('T13i', '8-meeting batch: Month completes exactly at the 8th meeting', before === 0 && JSON.stringify(f.call('completedMonths_', enr(f))) === '[1]', 'before=' + before);

  // Bulan 2 tidak boleh selesai sebelum bulan 1 (urutan tetap)
  f = setup(4);
  for (let n = 1; n <= 4; n++) att(f, 'SCH-M2-' + n, 'PRESENT');
  check('T13j', 'Month 2 cannot be completed while Month 1 is not (sequential order kept)', f.call('completedMonths_', enr(f)).length === 0);

  // Siswa tanpa baris attendance pada pertemuan yang sudah berjalan tidak menahan bulan, ditandai NOT_RECORDED
  f = setup(4);
  f.mk('Data_Siswa', { ID_Siswa: 'STU3', Nama_Lengkap: 'Joined late', Email: 's3@x.com', Nomor_WA: '0813', Password_Hash: 'x', Password_Salt: 'y', Must_Change_Password: false, Status_Akun: 'ACTIVE', Created_At: f.R('now_()'), Updated_At: f.R('now_()') });
  f.mk('Data_Enrollment', { ID_Enrollment: 'ENR3', ID_Siswa: 'STU3', ID_Batch: 'BAT-A', ID_Package: 'PKG1', Tanggal_Mulai: '2026-11-01', Tanggal_Selesai: '2027-01-31', Harga_Disepakati_Per_Bulan: 250000, Status: 'ACTIVE', Current_Month: 1, Current_Meeting: 0, Completion_Status: 'IN_PROGRESS', Created_At: f.R('now_()'), Updated_At: f.R('now_()') });
  ['PRESENT', 'PRESENT', 'PRESENT', 'PRESENT'].forEach((s2, i) => att(f, 'SCH-A' + (i + 1), s2));
  const e3 = f.R('findOne_("Data_Enrollment","ID_Enrollment","ENR3")');
  const c3 = f.call('studentMonthMeetings_', e3, 1).counts;
  check('T13k', 'Student with no attendance row on held meetings is not stuck; shown as NOT_RECORDED', JSON.stringify(f.call('completedMonths_', e3)) === '[1]' && c3.not_recorded === 4, JSON.stringify(c3));

  // Syarat sertifikat tetap memeriksa kehadiran minimum (aturan dipindah dari pembukaan bulan ke sertifikat)
  f = setup(4);
  ['ABSENT', 'ABSENT', 'ABSENT', 'ABSENT'].forEach((s2, i) => att(f, 'SCH-A' + (i + 1), s2));
  const el = f.call('certificateEligibility_', enr(f));
  check('T13l', 'Certificate eligibility still enforces minimum attendance and score', !el.eligible && el.reasons.some(r => /Attendance/.test(r)), el.reasons.join(' | '));
}

// ---------- T14: V44 (learning topic per batch, nilai sertifikat = nilai progress, deadline assignment, konten assessment) ----------
{
  const getEnr = (f, id) => f.R('findOne_("Data_Enrollment","ID_Enrollment","' + id + '")');
  const T = (f, b, m, name, topic, extra) => f.call('adminSaveLearningTopic_', f.tok.owner, Object.assign({ batch_id: b, month: m, name, topic }, extra || {}));

  // T14a-d: Learning topic per batch
  let f = F();
  const t1 = T(f, 'BAT-A', 1, 'Topik Bulan 1', 'Talking about self');
  let list = f.call('adminLearningTopics_', f.tok.owner, { batch_id: 'BAT-A' });
  check('T14a', 'Learning topic per batch tersimpan; next_month menunjuk bulan kosong berikutnya', list.topics.length === 1 && list.topics[0].name === 'Topik Bulan 1' && list.next_month === 2, JSON.stringify({ n: list.topics.length, next: list.next_month }));
  T(f, 'BAT-A', 2, '', 'Daily routines');
  list = f.call('adminLearningTopics_', f.tok.owner, { batch_id: 'BAT-A' });
  check('T14b', 'Topik bulan ke-2 ditambahkan pada batch yang sama; nama default "Topik Bulan 2"', list.topics.length === 2 && list.topics[1].name === 'Topik Bulan 2' && list.next_month === 3, JSON.stringify(list.topics.map(x => x.name)));
  const rowsA = f.call('monthlyTopicRows_', getEnr(f, 'ENR1')), rowsB = f.call('monthlyTopicRows_', getEnr(f, 'ENR2'));
  check('T14c', 'Topik batch A masuk ke data sertifikat siswa batch A, tidak bocor ke batch B', rowsA.topics[1] === 'Talking about self' && rowsA.topics[2] === 'Daily routines' && rowsA.names[1] === 'Topik Bulan 1' && !rowsB.topics[1], JSON.stringify({ a: rowsA.topics, b: rowsB.topics }));
  const bad = f.try('adminSaveLearningTopic_', f.tok.owner, { batch_id: 'BAT-A', month: 4, name: 'x', topic: 'y' });
  const bad2 = f.try('adminSaveLearningTopic_', f.tok.owner, { batch_id: 'BAT-A', month: 1, name: 'x', topic: '' });
  check('T14d', 'Bulan di luar durasi batch dan topik kosong ditolak', !bad.ok && !bad2.ok, (bad.msg || '') + ' | ' + (bad2.msg || ''));
  T(f, 'BAT-A', 2, 'Topik Bulan 2', 'Daily routines and habits', { id: list.topics[1].id });
  list = f.call('adminLearningTopics_', f.tok.owner, { batch_id: 'BAT-A' });
  f.call('adminDeleteLearningTopic_', f.tok.owner, { id: t1.id });
  const afterDel = f.call('adminLearningTopics_', f.tok.owner, { batch_id: 'BAT-A' });
  check('T14e', 'Edit mengubah baris yang sama (tanpa duplikat) dan Delete menghapusnya', list.topics.length === 2 && list.topics[1].topic === 'Daily routines and habits' && afterDel.topics.length === 1, JSON.stringify({ before: list.topics.length, after: afterDel.topics.length }));
  // fallback baris lama per Learning Package tetap jalan untuk bulan yang belum diisi per batch
  f.mk('Monthly_Topic', { ID_Topic: 'OLD1', ID_Package: 'PKG1', Learning_Package: 'Speaking 8', Month_No: 1, Urutan: 1, Topic: 'Package topic M1', Status: 'ACTIVE' });
  const fb = f.call('monthlyTopicRows_', getEnr(f, 'ENR1')), fbB = f.call('monthlyTopicRows_', getEnr(f, 'ENR2'));
  check('T14f', 'Bulan tanpa topik batch memakai topik paket lama; bulan dengan topik batch tidak tertimpa', fb.topics[1] === 'Package topic M1' && fb.topics[2] === 'Daily routines and habits' && fbB.topics[1] === 'Package topic M1', JSON.stringify(fb.topics));

  // T14g: nilai akhir sertifikat = nilai progress siswa
  f = F();
  const rep = (m, v) => f.call('adminSaveReport_', f.tok.owner, { enrollment_id: 'ENR1', month: m, listening: v, speaking: v, reading: v, writing: v, grammar: v });
  rep(1, 80); rep(2, 90); rep(2, 90);
  f.mk('Data_Report', { ID_Report: 'REP-DUP', ID_Enrollment: 'ENR1', Month_No: 2, Average: 10 });  // duplikat bulan 2 + bulan di luar durasi
  f.mk('Data_Report', { ID_Report: 'REP-OUT', ID_Enrollment: 'ENR1', Month_No: 9, Average: 10 });
  const prog = f.call('studentProgressOverview_', f.tok.s1), el = f.call('certificateEligibility_', getEnr(f, 'ENR1'));
  check('T14g', 'Nilai akhir sertifikat sama dengan overall_average di panel Progress siswa (85)', prog.overall_average === 85 && el.average === prog.overall_average, JSON.stringify({ progress: prog.overall_average, certificate: el.average }));

  // T14h-i: deadline assignment
  f = F();
  const a1 = f.call('adminSaveBatchAssignment_', f.tok.owner, { batch_id: 'BAT-A', month: 1, title: 'PR 1', description: 'Tulis 5 kalimat tentang dirimu.', status: 'ACTIVE', deadline: '2026-12-20' });
  const getA = () => f.call('adminBatchAssignments_', f.tok.owner, { batch_id: 'BAT-A' }).find(x => x.title === 'PR 1');
  const d1 = getA().deadline;
  f.call('adminSaveBatchAssignment_', f.tok.owner, { batch_assignment_id: a1.batch_assignment_id, batch_id: 'BAT-A', month: 1, title: 'PR 1', description: 'Tulis 5 kalimat tentang dirimu.', status: 'ACTIVE' });
  const d2 = getA().deadline;
  f.call('adminSaveBatchAssignment_', f.tok.owner, { batch_assignment_id: a1.batch_assignment_id, batch_id: 'BAT-A', month: 1, title: 'PR 1', description: 'Tulis 5 kalimat tentang dirimu.', status: 'ACTIVE', deadline: '' });
  const d3 = getA().deadline;
  const badDl = f.try('adminSaveBatchAssignment_', f.tok.owner, { batch_id: 'BAT-A', month: 1, title: 'PR 2', status: 'ACTIVE', deadline: '20-12-2026' });
  check('T14h', 'Deadline assignment tersimpan, dipertahankan bila tidak dikirim, dan bisa dikosongkan; format salah ditolak', d1 === '2026-12-20' && d2 === '2026-12-20' && !d3 && !badDl.ok, JSON.stringify({ d1, d2, d3, bad: badDl.msg }));
  f.call('adminSaveBatchAssignment_', f.tok.owner, { batch_assignment_id: a1.batch_assignment_id, batch_id: 'BAT-A', month: 1, title: 'PR 1', description: 'Tulis 5 kalimat tentang dirimu.', status: 'ACTIVE', deadline: '2026-01-05' });
  const sa = f.call('studentAssignments_', getEnr(f, 'ENR1'));
  const mine = (sa.assignments || sa).find(x => x.title === 'PR 1');
  check('T14i', 'Siswa menerima deskripsi tugas dan data deadline (untuk tampilan Open assignment)', mine && /5 kalimat/.test(mine.description) && mine.deadline === '2026-01-05' && mine.overdue === true, JSON.stringify(mine && { d: mine.description, dl: mine.deadline, o: mine.overdue }));

  // T14j-m: assessment builder (konten, pilihan, validasi, hapus soal)
  f = F();
  const asm = f.call('adminSaveAssessment_', f.tok.owner, { title: 'Listening 1', type: 'TEST', batch_id: 'BAT-A', duration_minutes: 10, max_attempts: 1, status: 'PUBLISHED', show_score: true, description: 'Dengarkan lalu jawab.',
    contents: [{ type: 'TEXT', title: 'Bacaan', text: 'Hello, my name is Siti.' }, { type: 'AUDIO', title: 'Rekaman', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing' }, { type: 'IMAGE', url: 'https://example.com/a.png' }] });
  let rows = f.call('adminAssessments_', f.tok.owner, {}), row = rows.find(x => x.id === asm.id);
  check('T14j', 'Assessment menyimpan konten teks/audio/gambar; tautan Drive diubah jadi file_id dan src', row.contents.length === 3 && row.contents[0].text.startsWith('Hello') && row.contents[1].file_id === '1AbCdEfGhIjKlMnOp' && /uc\?export=download/.test(row.contents[1].src) && row.contents[2].src === 'https://example.com/a.png', JSON.stringify(row.contents.map(c => c.type + ':' + (c.file_id || c.url || 'text'))));
  f.call('adminSaveAssessment_', f.tok.owner, { id: asm.id, title: 'Listening 1 (rev)', type: 'TEST', batch_id: 'BAT-A', duration_minutes: 10, max_attempts: 1, status: 'PUBLISHED', description: 'Dengarkan lalu jawab.' });
  row = f.call('adminAssessments_', f.tok.owner, {}).find(x => x.id === asm.id);
  const badBlock = f.try('adminSaveAssessment_', f.tok.owner, { id: asm.id, title: 'x', type: 'TEST', contents: [{ type: 'VIDEO', url: 'https://x.com/v' }] });
  check('T14k', 'Konten lama dipertahankan saat edit tanpa kirim konten; jenis konten tidak valid ditolak', row.contents.length === 3 && !badBlock.ok, badBlock.msg || '');
  const q = f.call('adminSaveAssessmentQuestion_', f.tok.owner, { assessment_id: asm.id, question_type: 'MCQ', prompt: 'Siapa nama dia?', options_json: '[{"id":"A","label":"Siti"},{"id":"B","label":"Budi"}]', correct_answer_json: '"A"', points: 1 });
  const badQ = f.try('adminSaveAssessmentQuestion_', f.tok.owner, { assessment_id: asm.id, question_type: 'MCQ', prompt: 'x', options_json: '[{"id":"A","label":"Siti"},{"id":"B","label":"Budi"}]', correct_answer_json: '"Z"' });
  const badTf = f.try('adminSaveAssessmentQuestion_', f.tok.owner, { assessment_id: asm.id, question_type: 'TRUE_FALSE', prompt: 'x', options_json: '[]', correct_answer_json: '"MAYBE"' });
  f.call('adminSaveAssessmentQuestion_', f.tok.owner, { assessment_id: asm.id, question_type: 'MATCHING', prompt: 'Jodohkan', options_json: '[{"id":"1","label":"Dog","choices":["Anjing","Kucing"]},{"id":"2","label":"Cat","choices":["Anjing","Kucing"]}]', correct_answer_json: '{"1":"Anjing","2":"Kucing"}', points: 2 });
  const qs = f.call('adminAssessmentQuestions_', f.tok.owner, { assessment_id: asm.id });
  check('T14l', 'Jawaban benar harus salah satu opsi; daftar soal admin membawa map_id untuk edit/hapus', !badQ.ok && !badTf.ok && qs.length === 2 && qs.every(x => x.map_id), JSON.stringify({ badQ: badQ.msg, badTf: badTf.msg, maps: qs.map(x => x.map_id) }));
  const st = f.call('studentAssessmentStart_', f.tok.s1, { assessment_id: asm.id });
  const sm = st.questions.find(x => x.type === 'MATCHING');
  f.call('studentAssessmentSaveAnswer_', f.tok.s1, { attempt_id: st.attempt_id, question_id: sm.id, answer: { '1': 'anjing', '2': 'Kucing' } });
  f.call('studentAssessmentSaveAnswer_', f.tok.s1, { attempt_id: st.attempt_id, question_id: st.questions.find(x => x.type === 'MCQ').id, answer: 'A' });
  const sub = f.call('studentAssessmentSubmit_', f.tok.s1, { attempt_id: st.attempt_id });
  check('T14m', 'Siswa menerima konten + instruksi, soal menjodohkan terkoreksi otomatis (nilai 100)', st.assessment.contents.length === 3 && st.assessment.description === 'Dengarkan lalu jawab.' && !('correct_answer' in sm) && sub.score === 100 && sub.status === 'GRADED', JSON.stringify(sub).slice(0, 160));
  f.call('adminRemoveAssessmentQuestion_', f.tok.owner, { map_id: qs[0].map_id });
  check('T14n', 'Hapus soal mengurangi jumlah soal assessment', f.call('adminAssessmentQuestions_', f.tok.owner, { assessment_id: asm.id }).length === 1, '');
}

// ===================== V45: edit siswa, achievement dari Report, tutor, email =====================
{
  const f = F();
  const owner = f.tok.owner, t1 = f.tok.t1, t2 = f.tok.t2;
  // T45a: edit data siswa
  const upd = f.try('adminUpdateStudent_', owner, { student_id: 'STU1', name: '  Siti   Aminah ', email: 'SITI.A@x.com', phone: '0813-111' });
  const stu = f.call('findOne_', 'Data_Siswa', 'ID_Siswa', 'STU1');
  const dupE = f.try('adminUpdateStudent_', owner, { student_id: 'STU1', name: 'Siti', email: 'S2@x.com', phone: '081234567' });
  const legacyPhone = f.try('adminUpdateStudent_', owner, { student_id: 'STU2', name: 'Budi Santoso', email: 's2@x.com', phone: '0812' });
  const badPhone = f.try('adminUpdateStudent_', owner, { student_id: 'STU2', name: 'Budi', email: 's2@x.com', phone: 'abc' });
  const badE = f.try('adminUpdateStudent_', owner, { student_id: 'STU1', name: 'Siti', email: 'bukan-email', phone: '0812' });
  const noAuth = f.try('adminUpdateStudent_', f.tok.s1, { student_id: 'STU1', name: 'X', email: 'x@x.com', phone: '0812' });
  check('T45a', 'Edit siswa: nama dirapikan, email dinormalkan; email ganda/tidak valid dan non-admin ditolak',
    upd.ok && stu.Nama_Lengkap === 'Siti Aminah' && stu.Email === 'siti.a@x.com' && stu.Nomor_WA === '0813-111' && !dupE.ok && /sudah dipakai/.test(dupE.msg) && !badE.ok && !noAuth.ok && legacyPhone.ok && !badPhone.ok,
    JSON.stringify({ n: stu.Nama_Lengkap, e: stu.Email, dup: dupE.msg, bad: badE.msg, legacy: legacyPhone.ok }));

  // T45b: achievement tidak lagi otomatis
  const ach = f.call('adminSaveAchievement_', owner, { batch_id: 'BAT-A', name: 'Month 1 Complete', type: 'AUTOMATIC', requirement_type: 'MONTH_COMPLETED', requirement_value: '1', status: 'ACTIVE' });
  const ach2 = f.call('adminSaveAchievement_', owner, { batch_id: 'BAT-A', name: 'Star Speaker', type: 'MANUAL', status: 'ACTIVE' });
  const achB = f.call('adminSaveAchievement_', owner, { batch_id: 'BAT-B', name: 'Other Batch', type: 'MANUAL', status: 'ACTIVE' });
  f.call('recalculateEnrollmentState_', 'ENR1');
  check('T45b', 'Tidak ada achievement yang diberikan otomatis setelah recalculate', f.call('sheetToObjects_', 'Student_Achievement').length === 0, '');

  // T45c: assign wajib setelah nilai bulan itu diinput
  const noRep = f.try('assignReportAchievement_', { role: 'OWNER', userId: 'ADM-OWNER' }, { enrollment_id: 'ENR1', month: 1, achievement_id: ach.id_achievement || ach.id });
  const achId = ach.id_achievement || ach.id, ach2Id = ach2.id_achievement || ach2.id, achBId = achB.id_achievement || achB.id;
  f.call('adminSaveReport_', owner, { enrollment_id: 'ENR1', month: 1, listening: 80, speaking: 80, reading: 80, writing: 80, grammar: 80 });
  const opts = f.call('adminReportAchievements_', owner, { enrollment_id: 'ENR1', month: 1 });
  const asg = f.call('adminAssignReportAchievement_', owner, { enrollment_id: 'ENR1', month: 1, achievement_id: achId });
  const asg2 = f.call('adminAssignReportAchievement_', owner, { enrollment_id: 'ENR1', month: 1, achievement_id: achId });
  const wrongBatch = f.try('adminAssignReportAchievement_', owner, { enrollment_id: 'ENR1', month: 1, achievement_id: achBId });
  const badMonth = f.try('adminAssignReportAchievement_', owner, { enrollment_id: 'ENR1', month: 9, achievement_id: achId });
  const rows = f.call('adminReports_', owner, {});
  check('T45c', 'Assign achievement: ditolak sebelum nilai diinput; setelahnya berhasil, idempoten, hanya achievement batch yang sama',
    !noRep.ok && /Input nilai/.test(noRep.msg) && opts.has_report && opts.achievements.length === 2 && opts.achievements.find(a => a.id === achId).suggested === true
      && asg.awarded === true && asg2.already_awarded === true && !wrongBatch.ok && !badMonth.ok,
    JSON.stringify({ noRep: noRep.msg, opts: opts.achievements.map(a => a.name), wrongBatch: wrongBatch.msg }));
  check('T45d', 'Tabel Report membawa nama achievement bulan itu; bulan tersimpan di Month_No',
    rows.length === 1 && rows[0].achievements.join() === 'Month 1 Complete' && Number(f.call('sheetToObjects_', 'Student_Achievement')[0].Month_No) === 1,
    JSON.stringify(rows[0] && rows[0].achievements));
  const studentProgress = f.call('studentProgressOverview_', f.tok.s1);
  const monthOneAchievements = studentProgress.months.find(x => x.month === 1).achievements;
  f.R('updateObject_("Data_Enrollment","ID_Enrollment","ENR1",{Status:"CANCELLED"})');
  const historicalProgress = f.call('studentProgressOverview_', f.tok.s1);
  const historyVisible = historicalProgress.months.find(x => x.month === 1).achievements;
  check('T45d2', 'Achievement hasil assign langsung muncul di Student Progress dan tetap terlihat sebagai riwayat saat enrollment nonaktif',
    monthOneAchievements.length === 1 && monthOneAchievements[0].name === 'Month 1 Complete' && historyVisible.length === 1 && historyVisible[0].name === 'Month 1 Complete',
    JSON.stringify({ active: monthOneAchievements.map(x => x.name), historical: historyVisible.map(x => x.name) }));
  f.R('updateObject_("Data_Enrollment","ID_Enrollment","ENR1",{Status:"ACTIVE"})');

  // T45e: revoke
  f.call('adminRevokeReportAchievement_', owner, { enrollment_id: 'ENR1', achievement_id: achId });
  const revAgain = f.try('adminRevokeReportAchievement_', owner, { enrollment_id: 'ENR1', achievement_id: achId });
  check('T45e', 'Hapus achievement berhasil; hapus ulang ditolak', f.call('sheetToObjects_', 'Student_Achievement').length === 0 && !revAgain.ok, revAgain.msg || '');

  // T45f: tutor hanya batch yang diampu
  const tSave = f.try('tutorSaveReport_', t1, { enrollment_id: 'ENR1', month: 2, listening: 70, speaking: 70, reading: 70, writing: 70, grammar: 70 });
  const tSaveOther = f.try('tutorSaveReport_', t2, { enrollment_id: 'ENR1', month: 2, listening: 10, speaking: 10, reading: 10, writing: 10, grammar: 10 });
  const tList1 = f.call('tutorReports_', t1, {}), tList2 = f.call('tutorReports_', t2, {});
  const tAsg = f.try('tutorAssignReportAchievement_', t1, { enrollment_id: 'ENR1', month: 2, achievement_id: ach2Id });
  const tAsgOther = f.try('tutorAssignReportAchievement_', t2, { enrollment_id: 'ENR1', month: 2, achievement_id: ach2Id });
  const tOpts = f.try('tutorReportAchievements_', t2, { enrollment_id: 'ENR1', month: 2 });
  check('T45f', 'Tutor input nilai & assign achievement untuk batch sendiri; batch tutor lain ditolak dan daftar report terfilter',
    tSave.ok && !tSaveOther.ok && tList1.length === 2 && tList2.length === 0 && tAsg.ok && !tAsgOther.ok && !tOpts.ok,
    JSON.stringify({ l1: tList1.length, l2: tList2.length, other: tSaveOther.msg }));
}

// T45g-j: email (reset link bertoken, pencatatan, error jelas)
{
  const f = F(); const sent = [];
  f.env.ctx.MailApp.sendEmail = o => { sent.push(o); };
  f.env.ctx.MailApp.getRemainingDailyQuota = () => 50;
  f.call('forgotPassword_', { email: 's1@x.com' });
  const m = sent[0] || { body: '', htmlBody: '' };
  const linkMatch = m.body.match(/https?:\/\/[^\s]+page=reset-password&token=([A-Za-z0-9]+)/);
  const rawToken = linkMatch && linkMatch[1];
  const resetRows = f.call('sheetToObjects_', 'Password_Reset_Tokens');
  const resetRow = resetRows[0] || {};
  check('T45g', 'Forgot Password mengirim reset link bertoken 60 menit, bukan password sementara',
    sent.length === 1 && !!rawToken && /RESET_PASSWORD|Temporary Password/.test(m.body) === false && /60 minutes/.test(m.body) && resetRow.Status === 'ACTIVE' && resetRow.Token_Hash === f.call('sha256Hex_', rawToken),
    JSON.stringify({ subject: m.subject, link_found: !!rawToken, status: resetRow.Status }));
  const log = f.call('sheetToObjects_', 'Email_Log');
  check('T45h', 'Pengiriman reset link tercatat di Email_Log (SENT, tipe RESET_LINK)', log.length === 1 && log[0].Status === 'SENT' && log[0].Email_Type === 'RESET_LINK' && Number(log[0].Quota_Remaining) === 49, JSON.stringify(log[0]));
  const reset = rawToken && f.call('resetPassword_', { token: rawToken, new_password: 'newstudentpass1' });
  const student = f.call('findOne_', 'Data_Siswa', 'ID_Siswa', 'STU1');
  check('T45h2', 'Token reset dapat dipakai sekali dan password baru tersimpan',
    !!reset && f.call('passwordMatches_', student, 'newstudentpass1') && f.call('findOne_', 'Password_Reset_Tokens', 'ID_Reset', resetRow.ID_Reset).Status === 'USED',
    JSON.stringify({ reset: !!reset, status: f.call('findOne_', 'Password_Reset_Tokens', 'ID_Reset', resetRow.ID_Reset).Status }));

  // Email failure must be visible to the caller and must not change the student's password.
  const fFail = F();
  const beforeStudent = fFail.call('findOne_', 'Data_Siswa', 'ID_Siswa', 'STU1');
  const beforeHash = beforeStudent.Password_Hash;
  fFail.env.ctx.MailApp.sendEmail = () => { throw new Error('You do not have permission to call MailApp.sendEmail. Required permissions: https://www.googleapis.com/auth/script.send_mail'); };
  const failedReset = fFail.try('forgotPassword_', { email: 's1@x.com' });
  const failedToken = fFail.call('sheetToObjects_', 'Password_Reset_Tokens')[0] || {};
  const failedLog = fFail.call('sheetToObjects_', 'Email_Log').filter(x => x.Status === 'FAILED');
  check('T45h3', 'Email gagal dikembalikan ke frontend, token dinonaktifkan, dan password lama tidak berubah',
    !failedReset.ok && /Izin kirim email belum diberikan/.test(failedReset.msg) && failedToken.Status === 'FAILED' && beforeHash === fFail.call('findOne_', 'Data_Siswa', 'ID_Siswa', 'STU1').Password_Hash && failedLog.length === 1,
    failedReset.msg);

  // invoice: kolom titik dua sejajar antar blok & error terlihat
  const r = f.call('adminGenerateBatchInvoices_', f.tok.owner, { batch_id: 'BAT-A', billing_month: '2026-12', due_date: '2026-12-05' });
  const inv = sent.find(x => /Invoice/.test(x.subject)) || { body: '' };
  const cols = inv.body.split('\n').filter(l => / : /.test(l)).map(l => l.indexOf(' : '));
  check('T45i', 'Email invoice terkirim; titik dua segaris di seluruh baris', r.email_sent_count >= 1 && cols.length >= 4 && cols.every(c => c === cols[0]), JSON.stringify({ sent: r.email_sent_count, cols }));

  f.env.ctx.MailApp.sendEmail = () => { throw new Error('You do not have permission to call MailApp.sendEmail. Required permissions: https://www.googleapis.com/auth/script.send_mail'); };
  const r2 = f.call('adminGenerateBatchInvoices_', f.tok.owner, { batch_id: 'BAT-B', billing_month: '2026-12', due_date: '2026-12-05' });
  const failLog = f.call('sheetToObjects_', 'Email_Log').filter(x => x.Status === 'FAILED');
  // T45k: kirim ulang email invoice
  f.env.ctx.MailApp.sendEmail = o => { sent.push(o); };
  const invs = f.call('adminInvoices_', f.tok.owner, { status: 'ALL' });
  const before = sent.length;
  const rs = f.try('adminResendInvoiceEmail_', f.tok.owner, { invoice_id: invs[0].id });
  f.call('updateObject_', 'Data_Invoice', 'ID_Invoice', invs[0].id, { Status: 'PAID' });
  const rsPaid = f.try('adminResendInvoiceEmail_', f.tok.owner, { invoice_id: invs[0].id });
  const rsTutor = f.try('adminResendInvoiceEmail_', f.tok.s1, { invoice_id: invs[0].id });
  check('T45k', 'Kirim ulang email invoice: terkirim untuk invoice belum lunas; ditolak bila lunas atau bukan admin',
    rs.ok && sent.length === before + 1 && !rsPaid.ok && !rsTutor.ok, JSON.stringify({ rs: rs.ok, paid: rsPaid.msg }));
  check('T45j', 'Email gagal: alasan yang bisa ditindaklanjuti dikembalikan ke admin dan dicatat (bukan disembunyikan)',
    r2.email_failed_count >= 1 && /authorizeEmail/.test(r2.email_error) && failLog.length >= 1 && /authorizeEmail/.test(failLog[0].Error_Message), r2.email_error);
}

const failed = results.filter(r => !r.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
require('fs').writeFileSync(process.env.OUT || '/tmp/results.json', JSON.stringify(results, null, 2));
