function certificateEligibility_(e) {
  var batch=findOne_("Data_Batch","ID_Batch",e.ID_Batch);
  var completed=completedMonths_(e), max=Number(batch.Durasi_Bulan||1);
  var schedules=doneSchedulesForBatch_(e.ID_Batch), doneIds={};
  schedules.forEach(function(x){doneIds[x.ID_Schedule]=true;});
  var attendance=findMany_("Student_Attendance","ID_Enrollment",e.ID_Enrollment);
  var attendancePct=schedules.length?attendance.filter(function(a){return doneIds[a.ID_Schedule]&&["PRESENT","LATE"].indexOf(a.Status)>=0;}).length/schedules.length*100:100;
  var assignments=findMany_("Batch_Assignment","ID_Batch",e.ID_Batch).filter(function(x){var a=findOne_("Data_Assignment","ID_Assignment",x.ID_Assignment);return x.Status==="ACTIVE"&&a&&a.Status==="ACTIVE"&&bool_(a.Required);});
  var sa=findMany_("Student_Assignment","ID_Enrollment",e.ID_Enrollment);
  var assignmentPct=assignments.length?assignments.filter(function(x){return sa.some(function(y){return y.ID_Batch_Assignment===x.ID_Batch_Assignment&&y.Status==="ACCEPTED";});}).length/assignments.length*100:100;
  // V44: nilai akhir = nilai progress (rata-rata nilai bulanan Data_Report), sama persis dengan panel Progress siswa.
  var allReports=findMany_("Data_Report","ID_Enrollment",e.ID_Enrollment), reports=progressMonthlyReports_(e,allReports), progressAvg=progressOverallAverage_(e,allReports), finalAverage=progressAvg===null?0:progressAvg;
  var invoices=findMany_("Data_Invoice","ID_Enrollment",e.ID_Enrollment).filter(function(i){return String(i.Status)!=="CANCELLED";}), expectedMonths=billingMonthsForEnrollment_(e), paymentOk=expectedMonths.length>0 && expectedMonths.every(function(m){return invoices.some(function(i){return billingMonthKey_(i.Billing_Month)===m && String(i.Status)==="PAID";});});
  var reasons=[];
  if(completed.length<max) reasons.push("All months must be completed.");
  if(attendancePct<Number(batch.Minimum_Attendance||80)) reasons.push("Attendance requirement not met.");
  if(finalAverage<Number(batch.Minimum_Score||75)) reasons.push("Minimum average score not met.");
  if(!paymentOk) reasons.push("All invoices must be paid.");
  return {eligible:reasons.length===0,reasons:reasons,attendance_percentage:Math.round(attendancePct*100)/100,assignment_percentage:Math.round(assignmentPct*100)/100,average:Math.round(finalAverage*100)/100,completed_months:completed.length,total_months:max,reports:reports};
}

function studentCertificate_(token) {
  var ctx=getAuthContext_(token,"STUDENT"), e=getSelectedStudentEnrollment_(token,ctx.userId), existing=findMany_("Data_Certificate","ID_Enrollment",e.ID_Enrollment)[0]||null, elig=certificateEligibility_(e);
  if(existing) return {status:existing.Status,eligible:elig.eligible,requirements:elig,certificate:{id:existing.ID_Certificate,no:existing.No_Sertifikat,verification_code:existing.Verification_Code,issue_date:formatIndonesianLongDate_(existing.Issue_Date),file_url:existing.File_URL||"",version:Number(existing.Version||1)}};
  return {status:elig.eligible?"ELIGIBLE":"LOCKED",eligible:elig.eligible,requirements:elig,certificate:null};
}

function adminCertificates_(token) {
  assertAdmin_(getAuthContext_(token,"ADMIN"));
  return sheetToObjects_("Data_Certificate").map(function(c){var e=findOne_("Data_Enrollment","ID_Enrollment",c.ID_Enrollment),s=e&&findOne_("Data_Siswa","ID_Siswa",e.ID_Siswa),b=e&&findOne_("Data_Batch","ID_Batch",e.ID_Batch);return {id:c.ID_Certificate,enrollment_id:c.ID_Enrollment,student_id:s&&s.ID_Siswa,student_name:s&&s.Nama_Lengkap,batch_name:b&&b.Nama_Batch,no:c.No_Sertifikat,verification_code:c.Verification_Code,issue_date:formatIndonesianLongDate_(c.Issue_Date),status:c.Status,version:Number(c.Version||1),file_url:c.File_URL||(c.File_ID?"https://drive.google.com/file/d/"+c.File_ID+"/view":""),file_id:c.File_ID||""};});
}

function adminCertificateEligibility_(token,data) {
  assertAdmin_(getAuthContext_(token,"ADMIN"));
  var e=findOne_("Data_Enrollment","ID_Enrollment",String(data.enrollment_id||"")); require_(e,"NOT_FOUND","Enrollment not found.");
  return certificateEligibility_(e);
}

// V40/V44: topik bulanan untuk sertifikat.
// Sumber utama (V44): topik yang diisi admin per BATCH (sheet Monthly_Topic, kolom ID_Batch) lewat panel Certificate > Learning Topics.
// Cadangan per bulan: baris lama per Learning Package (ID_Package / Learning_Package, diisi manual), lalu syllabus batch.
function monthlyTopicRows_(enrollment) {
  var res={topics:{},names:{}};
  try { ensureSheet_("Monthly_Topic",COGNIORA_SCHEMA.Monthly_Topic); } catch(ensureErr) { return res; }
  var batchId=String(enrollment&&enrollment.ID_Batch||"").trim();
  var pkg=findOne_("Data_Package","ID_Package",enrollment&&enrollment.ID_Package);
  var pkgId=String(enrollment&&enrollment.ID_Package||"").trim().toLowerCase();
  var pkgName=String(pkg&&pkg.Nama_Paket||"").trim().toLowerCase();
  var all=sheetToObjects_("Monthly_Topic").filter(function(r){return String(r.Status||"").toUpperCase()!=="INACTIVE";});
  var sorter=function(a,b){return Number(a.Month_No)-Number(b.Month_No)||Number(a.Urutan||0)-Number(b.Urutan||0);};
  var batchRows=all.filter(function(r){return batchId && String(r.ID_Batch||"").trim()===batchId;}).sort(sorter);
  var pkgRows=all.filter(function(r){
    if(String(r.ID_Batch||"").trim()) return false; // baris per-batch tidak ikut aturan paket
    var rid=String(r.ID_Package||"").trim().toLowerCase(), rname=String(r.Learning_Package||"").trim().toLowerCase();
    return (pkgId && (rid===pkgId || rname===pkgId)) || (pkgName && (rname===pkgName || rid===pkgName));
  }).sort(sorter);
  var fill=function(rows){
    rows.forEach(function(r){
      var m=Number(r.Month_No), t=String(r.Topic||"").trim();
      if(!m||!t) return;
      res.topics[m]=res.topics[m]?res.topics[m]+", "+t:t;
      var nm=String(r.Topic_Name||"").trim();
      if(nm) res.names[m]=res.names[m]?res.names[m]+", "+nm:nm;
    });
  };
  // Bulan yang sudah diisi admin per batch dipakai apa adanya; bulan lain jatuh ke baris lama per Learning Package.
  var batchMonths={};
  batchRows.forEach(function(r){var m=Number(r.Month_No); if(m&&String(r.Topic||"").trim()) batchMonths[m]=true;});
  fill(batchRows);
  fill(pkgRows.filter(function(r){return !batchMonths[Number(r.Month_No)];}));
  return res;
}

function monthlyTopicsForEnrollment_(enrollment) { return monthlyTopicRows_(enrollment).topics; }

function learningTopicClient_(r) {
  return {id:r.ID_Topic,batch_id:String(r.ID_Batch||""),month:Number(r.Month_No||0),name:String(r.Topic_Name||""),topic:String(r.Topic||""),order:Number(r.Urutan||1),status:String(r.Status||"ACTIVE")};
}

// Admin > Certificate > Learning Topics: pilih batch, lalu tambah topik per bulan (mis. "Topik Bulan 1" = "Talking about self").
function adminLearningTopics_(token,data) {
  assertAdmin_(getAuthContext_(token,"ADMIN"));
  var batchId=String((data||{}).batch_id||"").trim();
  var batch=findOne_("Data_Batch","ID_Batch",batchId); require_(batch,"VALIDATION_ERROR","Pilih batch terlebih dahulu.");
  ensureSheet_("Monthly_Topic",COGNIORA_SCHEMA.Monthly_Topic);
  var months=Math.max(1,Number(batch.Durasi_Bulan||1));
  var rows=sheetToObjects_("Monthly_Topic").filter(function(r){return String(r.ID_Batch||"").trim()===batchId;}).sort(function(a,b){return Number(a.Month_No)-Number(b.Month_No)||Number(a.Urutan||0)-Number(b.Urutan||0);});
  var used={}; rows.forEach(function(r){used[Number(r.Month_No)]=true;});
  var next=months; for(var m=1;m<=months;m++){ if(!used[m]){next=m;break;} }
  return {batch:{id:batch.ID_Batch,name:batch.Nama_Batch,months_total:months},topics:rows.map(learningTopicClient_),next_month:next};
}

function adminSaveLearningTopic_(token,data) {
  var ctx=getAuthContext_(token,"ADMIN"); assertAdmin_(ctx); data=data||{};
  ensureSheet_("Monthly_Topic",COGNIORA_SCHEMA.Monthly_Topic);
  var batch=findOne_("Data_Batch","ID_Batch",String(data.batch_id||"").trim()); require_(batch,"VALIDATION_ERROR","Pilih batch terlebih dahulu.");
  var months=Math.max(1,Number(batch.Durasi_Bulan||1));
  var month=Math.round(toNumber_(data.month,0));
  require_(month>=1&&month<=months,"VALIDATION_ERROR","Bulan harus antara 1 dan "+months+".");
  var topic=String(data.topic||"").trim(); require_(topic,"VALIDATION_ERROR","Topik wajib diisi.");
  var name=String(data.name||"").trim()||("Topik Bulan "+month);
  var id=String(data.id||"").trim(), old=id?findOne_("Monthly_Topic","ID_Topic",id):null;
  if(id) require_(old&&String(old.ID_Batch||"")===String(batch.ID_Batch),"NOT_FOUND","Learning topic tidak ditemukan pada batch ini.");
  var sameMonth=sheetToObjects_("Monthly_Topic").filter(function(r){return String(r.ID_Batch||"")===String(batch.ID_Batch)&&Number(r.Month_No)===month&&r.ID_Topic!==id;});
  var obj={ID_Topic:old?old.ID_Topic:makeId_("TPC"),ID_Package:old?String(old.ID_Package||""):"",Learning_Package:old?String(old.Learning_Package||""):"",Month_No:month,
    Urutan:old&&Number(old.Month_No)===month?Number(old.Urutan||1):sameMonth.length+1,Topic:topic,Status:"ACTIVE",ID_Batch:batch.ID_Batch,Topic_Name:name,
    Created_At:old?(old.Created_At||now_()):now_(),Updated_At:now_()};
  if(old) updateObject_("Monthly_Topic","ID_Topic",old.ID_Topic,obj); else appendObject_("Monthly_Topic",obj);
  audit_(ctx,old?"UPDATE_LEARNING_TOPIC":"CREATE_LEARNING_TOPIC","Monthly_Topic",obj.ID_Topic,batch.ID_Batch+" | Month "+month+" | "+topic,"SUCCESS");
  return learningTopicClient_(obj);
}

function adminDeleteLearningTopic_(token,data) {
  var ctx=getAuthContext_(token,"ADMIN"); assertAdmin_(ctx);
  var id=String((data||{}).id||"").trim(), r=findOne_("Monthly_Topic","ID_Topic",id);
  require_(r&&String(r.ID_Batch||"").trim(),"NOT_FOUND","Learning topic tidak ditemukan.");
  deleteById_("Monthly_Topic","ID_Topic",id);
  audit_(ctx,"DELETE_LEARNING_TOPIC","Monthly_Topic",id,String(r.ID_Batch)+" | Month "+r.Month_No,"SUCCESS");
  return {deleted:true};
}

function certificatePlaceholderMap_(student,enrollment,batch,program,eligibility,no,verification) {
  var map={No_Sertifikat:no,Nama_Lengkap:student.Nama_Lengkap,Program:program&&program.Nama_Program,Level:batch.Level,ID_Siswa:student.ID_Siswa,Nama_Batch:batch.Nama_Batch,ID_Batch:batch.ID_Batch,Tanggal_Mulai:formatIndonesianLongDate_(enrollment.Tanggal_Mulai),Tanggal_Selesai:formatIndonesianLongDate_(enrollment.Tanggal_Selesai),
    Rata_Rata_Akhir:eligibility.average?String(Math.round(eligibility.average*100)/100):"0",Predikat:predicateFromAverage_(eligibility.average),Tanggal_Diterbitkan:formatIndonesianLongDate_(new Date()),Kode_Verifikasi:verification};
  var rows=eligibility.reports||[];
  var syllabus=findMany_("Batch_Syllabus","ID_Batch",batch.ID_Batch), monthlyInfo=monthlyTopicRows_(enrollment), monthly=monthlyInfo.topics;
  var pkgRow=findOne_("Data_Package","ID_Package",enrollment&&enrollment.ID_Package);
  map.Learning_Package=pkgRow?pkgRow.Nama_Paket:"";
  for(var m=1;m<=Number(batch.Durasi_Bulan||1);m++){
    // Sumber utama: Monthly_Topic. Cadangan (jika belum diisi): syllabus batch.
    var topics=monthly[m]||syllabus.filter(function(x){return Number(x.Month_No)===m;}).sort(function(a,b){return Number(a.Urutan)-Number(b.Urutan);}).map(function(x){return x.Topik;}).filter(Boolean).join(", ");
    var rep=rows.filter(function(x){return Number(x.Month_No)===m;})[0];
    map["Topik_Bulan_"+m]=topics;
    map["Nama_Topik_Bulan_"+m]=monthlyInfo.names[m]||("Topik Bulan "+m);
    map["Rata_Rata_Bulan_"+m]=rep?String(rep.Average):"";
    map["Rata-rata_Bulan_"+m]=rep?String(rep.Average):"";
  }
  map.Learning_Performances=rows.sort(function(a,b){return Number(a.Month_No)-Number(b.Month_No);}).map(function(r){
    var topic=map["Topik_Bulan_"+Number(r.Month_No)]||"";
    return "Month "+r.Month_No+" — "+topic+" — Average: "+r.Average;
  }).join("\n");
  return map;
}

function adminGenerateCertificate_(token,data,action) {
  var ctx=getAuthContext_(token,"ADMIN"), e=null, existing=null;
  if(action==="GENERATED") e=findOne_("Data_Enrollment","ID_Enrollment",String(data.enrollment_id||""));
  else {
    existing=findOne_("Data_Certificate","ID_Certificate",String(data.certificate_id||""));
    require_(existing,"NOT_FOUND","Certificate not found.");
    e=findOne_("Data_Enrollment","ID_Enrollment",existing.ID_Enrollment);
  }
  require_(e,"NOT_FOUND","Enrollment not found.");
  var eligibility=certificateEligibility_(e); require_(eligibility.eligible,"CERTIFICATE_NOT_ELIGIBLE","Student is not eligible for the certificate.",eligibility);
  var templateId=getSetting_("CERTIFICATE_TEMPLATE_ID","");
  require_(templateId,"CERTIFICATE_NOT_ELIGIBLE","Certificate template ID is not configured.");
  var student=findOne_("Data_Siswa","ID_Siswa",e.ID_Siswa), batch=findOne_("Data_Batch","ID_Batch",e.ID_Batch), program=findOne_("Data_Program","ID_Program",batch.ID_Program);
  if(!existing) existing=findMany_("Data_Certificate","ID_Enrollment",e.ID_Enrollment)[0]||null;
  var no=existing?existing.No_Sertifikat:makeCertificateNumber_(batch);
  var verification=existing?existing.Verification_Code:"CGN-"+randomHex_(12);
  var version=existing?Number(existing.Version||1)+1:1;
  var certFolderId=studentSubfolderId_(student.Student_Folder_ID,"Certificates");
  var tmpDocId="", pdfFile=null;
  try {
    var tmp=DriveApp.getFileById(templateId).makeCopy("COGNIORA_CERT_"+student.ID_Siswa+"_v"+version);
    tmpDocId=tmp.getId();
    var doc=DocumentApp.openById(tmpDocId), body=doc.getBody(), map=certificatePlaceholderMap_(student,e,batch,program,eligibility,no,verification);
    Object.keys(map).forEach(function(k){body.replaceText(escapeRegex_("{{"+k+"}}"),String(map[k]||""));});
    doc.saveAndClose();
    var pdf=UrlFetchApp.fetch("https://docs.google.com/document/d/"+encodeURIComponent(tmpDocId)+"/export?format=pdf",{headers:{Authorization:"Bearer "+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
    require_(pdf.getResponseCode()===200,"DRIVE_ERROR","Could not export certificate PDF.");
    pdfFile=DriveApp.getFolderById(certFolderId).createFile(pdf.getBlob().setName(no+"_v"+version+".pdf"));
    shareFileWithStudent_(pdfFile.getId(),student.Email);
    var cert={ID_Certificate:existing?existing.ID_Certificate:makeId_("CERT"),ID_Enrollment:e.ID_Enrollment,No_Sertifikat:no,Verification_Code:verification,Issue_Date:today_(),File_ID:pdfFile.getId(),File_URL:pdfFile.getUrl(),Status:"ISSUED",Version:version,Generated_At:now_(),Generated_By:ctx.userId};
    if(existing) updateObject_("Data_Certificate","ID_Certificate",existing.ID_Certificate,cert); else appendObject_("Data_Certificate",cert);
    appendObject_("Certificate_History",{ID_History:makeId_("CHIS"),ID_Certificate:cert.ID_Certificate,Version:version,Action:action||"GENERATED",Previous_File_ID:existing?existing.File_ID:"",New_File_ID:pdfFile.getId(),Reason:String(data.reason||""),Performed_By:ctx.userId,Performed_At:now_()});
    try{sendCertificateEmail_(student,cert);}catch(e2){}
    audit_(ctx,action||"GENERATE_CERTIFICATE","Data_Certificate",cert.ID_Certificate,"Certificate version "+version,"SUCCESS");
    return {certificate:{id:cert.ID_Certificate,no:cert.No_Sertifikat,verification_code:cert.Verification_Code,file_url:cert.File_URL,version:cert.Version,status:cert.Status}};
  } finally {
    if(tmpDocId) try{DriveApp.getFileById(tmpDocId).setTrashed(true);}catch(e3){}
  }
}

function adminRevokeCertificate_(token,data) {
  var ctx=getAuthContext_(token,"ADMIN"), c=findOne_("Data_Certificate","ID_Certificate",String(data.certificate_id||"")); require_(c,"NOT_FOUND","Certificate not found.");
  updateObject_("Data_Certificate","ID_Certificate",c.ID_Certificate,{Status:"LOCKED"});
  appendObject_("Certificate_History",{ID_History:makeId_("CHIS"),ID_Certificate:c.ID_Certificate,Version:Number(c.Version||1)+1,Action:"REVOKED",Previous_File_ID:c.File_ID,New_File_ID:c.File_ID,Reason:String(data.reason||"Certificate revoked."),Performed_By:ctx.userId,Performed_At:now_()});
  return {revoked:true};
}

// V42: View certificate (student) -> Drive.
function studentCertificateDriveLink_(token,data) {
  var ctx=getAuthContext_(token,"STUDENT"), e=getSelectedStudentEnrollment_(token,ctx.userId);
  require_(e,"NOT_FOUND","No enrollment found.");
  var cert=findMany_("Data_Certificate","ID_Enrollment",e.ID_Enrollment)[0];
  require_(cert && cert.File_ID,"NOT_FOUND","Certificate file is not available yet.");
  return driveViewLinkForStudent_(String(cert.File_ID),ctx.userId);
}
