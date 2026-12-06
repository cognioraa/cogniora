// V45: URL portal untuk tautan di email. Urutan prioritas:
//  1) Script Property COGNIORA_LOGIN_URL  2) konstanta COGNIORA_LOGIN_URL  3) Data_Settings.LOGIN_URL
//  4) URL portal yang dikirim proxy Vercel (env PORTAL_URL / VERCEL_PROJECT_PRODUCTION_URL)  5) URL Web App GAS itu sendiri.
// Sebelumnya (3) kosong => baris "Login" dan tautan di email kosong.
var COGNIORA_REQUEST_PORTAL_URL_ = "";

function setRequestPortalUrl_(url) {
  var u=String(url||"").trim().replace(/\/+$/,"");
  // Hanya terima URL https tanpa spasi/tanda kutip (dipakai sebagai href di email).
  COGNIORA_REQUEST_PORTAL_URL_=/^https:\/\/[^\s"'<>]+$/i.test(u)?u:"";
}

function getLoginUrl_() {
  var propsUrl=""; try { propsUrl=PropertiesService.getScriptProperties().getProperty("COGNIORA_LOGIN_URL")||""; } catch(e) {}
  var url=String(propsUrl||COGNIORA_LOGIN_URL||"").trim();
  if(url) return url;
  var configured=""; try { configured=String(getSetting_("LOGIN_URL","")||"").trim(); } catch(e2) {}
  if(configured) return configured;
  if(COGNIORA_REQUEST_PORTAL_URL_) return COGNIORA_REQUEST_PORTAL_URL_;
  try { return String(ScriptApp.getService().getUrl()||"").trim(); } catch(e3) {}
  return "";
}

// V43/V45: semua email memakai satu format rapi. Label dan titik dua SELALU sejajar:
//  - HTML : tabel 3 kolom (label | : | nilai) dengan lebar kolom label TETAP -> titik dua berada di posisi yang sama
//           pada seluruh baris di seluruh blok email (bukan hanya di dalam satu tabel).
//  - Teks : label diberi spasi sampai sama panjang di SELURUH email (cadangan untuk email plain-text).
function escHtml_(v) {
  return String(v==null?"":v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

var COGNIORA_EMAIL_LABEL_WIDTH_PX = 160;

// blocks: string | {p:[baris,...]} | {rows:[[label,nilai,{mono:true,link:true,bold:true}],...]} | {url:"https://...",label:"Tombol"} | {sig:[baris,...]}
function composeEmail_(greeting,blocks) {
  var FONT='font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#222';
  var text=[greeting,""], body=['<p style="margin:0 0 14px">'+escHtml_(greeting)+'</p>'];
  // Lebar label teks = label terpanjang di SELURUH email, supaya titik dua sejajar antar-blok.
  var w=0; blocks.forEach(function(b){ if(b&&b.rows) b.rows.forEach(function(r){ w=Math.max(w,String(r[0]).length); }); });
  blocks.forEach(function(b){
    if(typeof b==="string") b={p:[b]};
    if(b.p) {
      text.push(b.p.join("\n"),"");
      body.push('<p style="margin:0 0 14px">'+b.p.map(escHtml_).join("<br>")+'</p>');
    } else if(b.rows) {
      var rows=b.rows.filter(function(r){ var o=r[2]||{}; return !(o.link && !String(r[1]||"").trim()); });
      if(!rows.length) return;
      rows.forEach(function(r){ text.push(String(r[0])+new Array(w-String(r[0]).length+1).join(" ")+" : "+r[1]); });
      text.push("");
      body.push('<div style="margin:0 0 16px;padding:12px 16px;background:#f6f7fb;border:1px solid #e5e7eb;border-radius:8px"><table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;'+FONT+'">'+rows.map(function(r){
        var o=r[2]||{}, v=String(r[1]==null?"":r[1]), val;
        if(o.link) val='<a href="'+escHtml_(v)+'" style="color:#4f46e5;word-break:break-all">'+escHtml_(v)+'</a>';
        else if(o.mono) val='<span style="font-family:Consolas,Menlo,monospace;font-weight:bold;letter-spacing:.5px">'+escHtml_(v)+'</span>';
        else if(o.bold) val='<strong>'+escHtml_(v)+'</strong>';
        else val=escHtml_(v);
        return '<tr><td style="width:'+COGNIORA_EMAIL_LABEL_WIDTH_PX+'px;padding:3px 0;vertical-align:top;color:#555">'+escHtml_(r[0])+'</td><td style="width:14px;padding:3px 8px 3px 0;vertical-align:top;text-align:center;color:#555">:</td><td style="padding:3px 0;vertical-align:top">'+val+'</td></tr>';
      }).join("")+'</table></div>');
    } else if(b.url) {
      if(!String(b.url).trim()) return;
      text.push(b.url,"");
      if(b.label) body.push('<p style="margin:0 0 8px"><a href="'+escHtml_(b.url)+'" style="display:inline-block;padding:10px 20px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold">'+escHtml_(b.label)+'</a></p><p style="margin:0 0 14px;font-size:12px;color:#777">'+escHtml_(b.url)+'</p>');
      else body.push('<p style="margin:0 0 14px"><a href="'+escHtml_(b.url)+'" style="color:#4f46e5;word-break:break-all">'+escHtml_(b.url)+'</a></p>');
    } else if(b.sig) {
      text.push(b.sig.join("\n"));
      body.push('<p style="margin:18px 0 0;color:#555">'+b.sig.map(escHtml_).join("<br>")+'</p>');
    }
  });
  var html='<div style="background:#eef0f6;padding:24px 12px"><div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;'+FONT+'">'
    +'<div style="background:#4f46e5;color:#ffffff;padding:16px 24px;font-size:18px;font-weight:bold;letter-spacing:.6px">COGNIORA</div>'
    +'<div style="padding:24px">'+body.join("")+'</div>'
    +'<div style="padding:12px 24px;background:#fafafa;border-top:1px solid #eee;color:#888;font-size:12px">This is an automated message from COGNIORA. Please do not reply to this email.</div>'
    +'</div></div>';
  return {text:text.join("\n").replace(/\n+$/,""),html:html};
}

// V45: pesan galat yang bisa ditindaklanjuti (bukan "action tidak valid"/diam).
function emailErrorMessage_(err) {
  var raw=String(err&&err.message||err||"Unknown error");
  if(/permission|authori[sz]|scope|not authorized/i.test(raw)) return "Izin kirim email belum diberikan. Jalankan authorizeEmail() sekali dari editor Apps Script, lalu Deploy > Manage deployments > New version. ("+raw+")";
  if(/quota|too many times|limit exceeded|service invoked/i.test(raw)) return "Kuota harian email Google Apps Script habis. Coba lagi besok. ("+raw+")";
  if(/invalid (email|argument)|recipient/i.test(raw)) return "Alamat email tujuan tidak valid. ("+raw+")";
  return "Email gagal dikirim: "+raw;
}

function logEmail_(to,subject,type,status,error,quota) {
  try {
    appendObject_("Email_Log",{ID_Email:makeId_("EML"),Sent_At:now_(),To_Email:String(to||""),Subject:String(subject||"").substring(0,200),Email_Type:String(type||""),Status:status,Error_Message:String(error||"").substring(0,500),Quota_Remaining:quota==null?"":quota});
  } catch(e) { /* pencatatan tidak boleh menggagalkan pengiriman */ }
}

// V46: MailApp memotong kuota harian tetapi TIDAK menyimpan salinan di folder Sent akun pengirim, sehingga email tampak
// "tidak terkirim" walau kuota berkurang. GmailApp mengirim lewat akun yang sama (kuota sama) dan salinannya muncul di Sent.
// Bila scope Gmail belum disetujui, otomatis kembali ke MailApp (perilaku lama); galat lain (mis. kuota) tetap dilempar.
function deliverEmail_(to,subject,m) {
  if(typeof GmailApp!=="undefined") {
    try {
      GmailApp.sendEmail(to,subject,m.text,{htmlBody:m.html,name:"COGNIORA"});
      return "GmailApp";
    } catch(gErr) {
      if(!/permission|authori[sz]|scope|not authorized|access denied/i.test(String(gErr&&gErr.message||gErr))) throw gErr;
    }
  }
  MailApp.sendEmail({to:to,subject:subject,body:m.text,htmlBody:m.html,name:"COGNIORA"});
  return "MailApp";
}

function sendCogniEmail_(to,subject,greeting,blocks,type) {
  var m=composeEmail_(greeting,blocks), quota=null;
  try {
    try { quota=MailApp.getRemainingDailyQuota(); } catch(qe) { quota=null; }
    if(quota!==null && quota<1) throw new Error("Daily email quota exceeded");
    deliverEmail_(to,subject,m);
  } catch(err) {
    var msg=emailErrorMessage_(err);
    logEmail_(to,subject,type,"FAILED",msg,quota);
    throw apiError_("EMAIL_FAILED",msg);
  }
  logEmail_(to,subject,type,"SENT","",quota===null?"":quota-1);
}

var COGNIORA_SIGNATURE = ["COGNIORA","Learning, Progress, and Growth."];

function sendWelcomeEmail_(student,temporaryPassword) {
  var to=student.Email;
  require_(validEmail_(to),"VALIDATION_ERROR","Student email is invalid.");
  sendCogniEmail_(to,"Welcome to COGNIORA — Your Student Account","Hello "+student.Nama_Lengkap+",",[
    {p:["Welcome to COGNIORA.","Your student account has been created."]},
    {rows:[["Student ID",student.ID_Siswa],["Email",to],["Temporary Password",temporaryPassword,{mono:true}],["Login",getLoginUrl_(),{link:true}]]},
    "For your security, you will be required to change your password after your first login.",
    "Please keep your login credentials private.",
    {sig:COGNIORA_SIGNATURE}
  ],"WELCOME");
}

function sendResetEmail_(student,rawToken) {
  var base=String(getLoginUrl_()||"").trim();
  require_(/^https:\/\//i.test(base),"CONFIGURATION_ERROR","Portal login URL belum dikonfigurasi. Atur COGNIORA_LOGIN_URL atau PORTAL_URL.");
  var sep=base.indexOf("?")>=0?"&":"?";
  var link=base+sep+"page=reset-password&token="+encodeURIComponent(rawToken);
  sendCogniEmail_(student.Email,"COGNIORA — Reset your password","Hello "+student.Nama_Lengkap+",",[
    "We received a request to reset your COGNIORA password.",
    "Reset your password here:",
    {url:link,label:"Reset Password"},
    "This link expires in 60 minutes and can only be used once.",
    "If you did not request this, you can ignore this email.",
    {sig:["COGNIORA"]}
  ],"RESET_LINK");
}

function sendCertificateEmail_(student,cert) {
  if(!student || !student.Email || !cert || !cert.File_URL) return;
  sendCogniEmail_(student.Email,"COGNIORA — Certificate Available","Hello "+student.Nama_Lengkap+",",[
    "Congratulations! Your COGNIORA certificate is now available.",
    {rows:[["Certificate No",cert.No_Sertifikat],["Verification Code",cert.Verification_Code,{mono:true}],["Version",cert.Version],["Certificate File",cert.File_URL,{link:true}]]},
    {sig:["COGNIORA"]}
  ],"CERTIFICATE");
}

function sendTemporaryPasswordEmail_(student,temporaryPassword) {
  var to=student.Email;
  require_(validEmail_(to),"VALIDATION_ERROR","Student email is invalid.");
  sendCogniEmail_(to,"COGNIORA — Your Temporary Password","Hello "+student.Nama_Lengkap+",",[
    "We received a request to reset your COGNIORA password.",
    {rows:[["Student ID",student.ID_Siswa],["Email",to],["Temporary Password",temporaryPassword,{mono:true}],["Login",getLoginUrl_(),{link:true}]]},
    {p:["You will be asked to change this password right after you log in.","If you did not request this, please contact COGNIORA support immediately."]},
    {sig:COGNIORA_SIGNATURE}
  ],"RESET_PASSWORD");
}

// V38: email invoice otomatis setelah invoice digenerate admin.
function formatRupiah_(n) {
  var v=Math.round(Number(n||0)), s=String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g,".");
  return (v<0?"-":"")+"Rp "+s;
}

function invoiceMonthLabel_(key) {
  var names=["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"], m=String(key||"").split("-");
  return (m.length>=2 && names[Number(m[1])-1]) ? names[Number(m[1])-1]+" "+m[0] : String(key||"");
}

function sendInvoiceEmail_(student,enrollment,invoice) {
  var to=student&&student.Email;
  require_(validEmail_(to),"VALIDATION_ERROR","Student email is invalid.");
  var batch=findOne_("Data_Batch","ID_Batch",enrollment.ID_Batch);
  var accounts=(typeof getPaymentAccounts_==="function"?getPaymentAccounts_():[]).filter(function(a){return a.number;});
  var monthLabel=invoiceMonthLabel_(billingMonthKey_(invoice.Billing_Month));
  var rows=[["Invoice Number",invoice.Invoice_Number],["Batch",batch?batch.Nama_Batch:"-"],["Billing Month",monthLabel],["Due Date",toClientDate_(invoice.Due_Date)]];
  if(Number(invoice.Diskon_Persen||0)>0) {
    rows.push(["Original Price",formatRupiah_(invoice.Harga_Asli)]);
    rows.push(["Referral Discount","-"+formatRupiah_(invoice.Potongan_Nominal)+" ("+invoice.Kode_Referral+", "+invoice.Diskon_Persen+"%)"]);
  }
  rows.push(["Amount to Pay",formatRupiah_(invoice.Nominal),{bold:true}]);
  var blocks=["Your COGNIORA invoice is ready.",{rows:rows}];
  if(accounts.length) {
    blocks.push("Payment methods:");
    blocks.push({rows:accounts.map(function(a){return [a.bank,a.number+(a.holder?" a.n. "+a.holder:"")];})});
  }
  blocks.push("After transferring, log in and upload your payment proof on the Payment page:",{url:getLoginUrl_(),label:"Open COGNIORA"},{sig:COGNIORA_SIGNATURE});
  sendCogniEmail_(to,"COGNIORA Invoice "+invoice.Invoice_Number+" — "+monthLabel,"Hello "+student.Nama_Lengkap+",",blocks,"INVOICE");
}

// V45: kirim ulang email invoice yang sudah ada (mis. setelah izin email diperbaiki). Hanya Owner (lewat namespace admin.*).
function adminResendInvoiceEmail_(token,data) {
  var ctx=getAuthContext_(token,"ADMIN"); assertAdmin_(ctx);
  var inv=findOne_("Data_Invoice","ID_Invoice",String(data&&data.invoice_id||""));
  require_(inv,"NOT_FOUND","Invoice not found.");
  require_(String(inv.Status)!=="CANCELLED"&&String(inv.Status)!=="PAID","VALIDATION_ERROR","Invoice sudah lunas atau dibatalkan; email tidak dikirim.");
  var enr=findOne_("Data_Enrollment","ID_Enrollment",inv.ID_Enrollment); require_(enr,"NOT_FOUND","Enrollment not found.");
  var student=findOne_("Data_Siswa","ID_Siswa",enr.ID_Siswa); require_(student,"NOT_FOUND","Student not found.");
  try {
    sendInvoiceEmail_(student,enr,inv);
    audit_(ctx,"INVOICE_EMAIL","Data_Invoice",inv.ID_Invoice,"Invoice email resent","SUCCESS");
  } catch(err) {
    try { audit_(ctx,"INVOICE_EMAIL","Data_Invoice",inv.ID_Invoice,String(err&&err.message||err),"FAILED"); } catch(a) {}
    throw err;
  }
  return {sent:true,to:student.Email,invoice_number:inv.Invoice_Number};
}
