/**
 * SI Handyman & Home Repair: lead inbox.
 *
 * Paste this into Extensions > Apps Script in a new Google Sheet.
 * Run setup() once, then deploy it as a web app. Full steps are in the launch guide.
 *
 * Each request becomes one row in the Leads tab. Photos go to a private Drive
 * folder, and you get an email. Nothing is shared publicly.
 */

// Where new-lead emails go. Leave empty to use the Google account that owns this script.
var NOTIFY_EMAIL = '';

// Set to true to send each customer a short "we have your request" email from your Gmail address.
// Leave it off if spam becomes a problem, because the form can then make your account send email.
var SEND_CUSTOMER_RECEIPT = false;

var BUSINESS = 'SI Handyman & Home Repair';
var SERVICE_ZIPS = ['30144', '30152', '30101', '30102', '30008', '30060', '30062', '30064', '30066', '30067', '30068',
  '30188', '30189', '30127', '30132', '30157', '30141', '30106', '30126', '30080', '30082', '30168'];
var SERVICES = ['General home repairs', 'Drywall patching and repair', 'Door and hardware repairs', 'Furniture assembly',
  'TV mounting', 'Shelf and curtain rod installation', 'Cabinet hardware installation', 'Caulking and weatherstripping',
  'Minor fence repairs', 'Rental property maintenance', 'Home maintenance punch lists', 'Small home improvement projects', 'Something else'];
var STATUSES = ['New', 'Replied', 'Quoted', 'Would book', 'Declined price', 'No answer', 'Not a fit', 'Spam or test'];
var HEADERS = ['Received', 'Request', 'Status', 'Quoted price', 'Name', 'Contact by', 'Phone', 'Email', 'ZIP', 'In area',
  'Service', 'Description', 'Preferred date', 'Length of list', 'Photos', 'Source', 'Medium', 'Campaign',
  'First page', 'Referrer', 'Notes', 'Submission ID'];
var ID_COL = HEADERS.length;
var MAX_PHOTOS = 5;
var MAX_PHOTO_CHARS = 6 * 1024 * 1024; // base64 characters, about 4.5 MB per photo

/** Opening the web app address in a browser shows this, so you can tell it is live. */
function doGet() {
  return json_({ ok: true, message: BUSINESS + ' lead form is running.' });
}

/** Receives a request from the website. Answers ok only after the row is saved. */
function doPost(e) {
  var data, lead;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'unreadable' });
  }
  // Bots fill the hidden field or submit instantly. Answer politely and save nothing.
  if (text_(data.website, 200) || Number(data.seconds) < 3) return json_({ ok: true, ref: '' });

  lead = clean_(data);
  var problem = check_(lead);
  if (problem) return json_({ ok: false, error: problem });

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
  } catch (err) {
    return json_({ ok: false, error: 'busy' });
  }

  var sheet, row;
  try {
    sheet = leads_();
    var last = sheet.getLastRow();
    // The same request sent twice, such as a retry on a weak signal, is saved once.
    if (last > 1) {
      var ids = sheet.getRange(2, ID_COL, last - 1, 1).getValues();
      for (var i = ids.length - 1; i >= 0; i--) {
        if (String(ids[i][0]) === lead.id) {
          return json_({ ok: true, ref: String(sheet.getRange(i + 2, 2).getValue()) });
        }
      }
    }
    lead.ref = nextRef_();
    row = last + 1;
    // Text columns are set to plain text first, so a value can never run as a formula.
    sheet.getRange(row, 5, 1, HEADERS.length - 4).setNumberFormat('@');
    sheet.getRange(row, 1, 1, HEADERS.length).setValues([[
      new Date(), lead.ref, 'New', '', safe_(lead.name), lead.contact, safe_(lead.phone), safe_(lead.email),
      lead.zip, SERVICE_ZIPS.indexOf(lead.zip) >= 0 ? 'Yes' : 'No', safe_(lead.service), safe_(lead.description), lead.date,
      safe_(lead.visit), lead.photos.length ? 'Saving' : '', safe_(lead.source), safe_(lead.medium), safe_(lead.campaign),
      safe_(lead.landing), safe_(lead.referrer), '', safe_(lead.id)
    ]]);
    SpreadsheetApp.flush();
  } catch (err) {
    console.error('Could not save lead: ' + err);
    return json_({ ok: false, error: 'not saved' });
  } finally {
    lock.releaseLock();
  }

  // The lead is safe now. A problem with photos or email must not turn into an error for the customer.
  var photoLink = '';
  if (lead.photos.length) {
    try {
      photoLink = savePhotos_(lead);
      sheet.getRange(row, 15).setValue(photoLink);
    } catch (err) {
      console.error('Photos for ' + lead.ref + ': ' + err);
      sheet.getRange(row, 15).setValue('Photos could not be saved. Ask the customer to resend.');
    }
  }
  try {
    notify_(lead, photoLink);
  } catch (err) {
    console.error('Email for ' + lead.ref + ': ' + err);
  }
  return json_({ ok: true, ref: lead.ref });
}

/** Run once from the editor. Builds the tabs and asks for permission. Safe to run again. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());

  var leads = ss.getSheetByName('Leads') || ss.insertSheet('Leads', 0);
  leads.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#12284b').setFontColor('#ffffff');
  leads.setFrozenRows(1);
  leads.getRange('A2:A').setNumberFormat('mmm d, yyyy h:mm am/pm');
  leads.getRange('D2:D').setNumberFormat('$#,##0');
  leads.getRange('C2:C').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
  leads.setColumnWidth(12, 360);
  leads.hideColumns(ID_COL);

  scorecard_(ss);
  weekly_(ss);
  photoFolder_();
  var blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);

  MailApp.sendEmail(owner_(), BUSINESS + ': lead inbox is ready',
    'Your lead spreadsheet is set up:\n' + ss.getUrl() + '\n\nNext, deploy the web app and paste its address into assets/config.js.');
}

/** Totals that update themselves. Rows marked "Spam or test" are left out. */
function scorecard_(ss) {
  var s = ss.getSheetByName('Scorecard') || ss.insertSheet('Scorecard', 1);
  s.clear();
  var real = 'COUNTIFS(Leads!B2:B,"SI-*",Leads!C2:C,"<>Spam or test"';
  var rows = [
    ['30-day scorecard', ''],
    ['All real requests', '=' + real + ')'],
    ['In the service area', '=' + real + ',Leads!J2:J,"Yes")'],
    ['Quoted (any answer)', '=' + real + ',Leads!C2:C,"Quoted")+' + real + ',Leads!C2:C,"Would book")+' + real + ',Leads!C2:C,"Declined price")'],
    ['Would book at the quoted price', '=' + real + ',Leads!C2:C,"Would book")'],
    ['Would book, as a share of quotes', '=IFERROR(B5/B4,0)'],
    ['Average quoted price', '=IFERROR(AVERAGEIFS(Leads!D2:D,Leads!D2:D,">0",Leads!C2:C,"<>Spam or test"),0)'],
    ['Value of "Would book" requests', '=SUMIFS(Leads!D2:D,Leads!C2:C,"Would book")'],
    ['', ''],
    ['Service', 'Requests']
  ].concat(SERVICES.map(function (n) { return [n, '=' + real + ',Leads!K2:K,"' + n + '")']; }))
   .concat([['', ''], ['ZIP code', 'Requests']])
   .concat(SERVICE_ZIPS.map(function (z) { return [z, '=SUMPRODUCT((Leads!I2:I&""="' + z + '")*(Leads!C2:C<>"Spam or test"))']; }))
   .concat([['Other ZIP codes', '=B2-B3']]);
  s.getRange(1, 1, rows.length, 1).setNumberFormat('@');
  s.getRange(1, 1, rows.length, 2).setValues(rows);
  var zipHead = 10 + SERVICES.length + 2;
  [1, 10, zipHead].forEach(function (r) { s.getRange(r, 1, 1, 2).setFontWeight('bold').setBackground('#12284b').setFontColor('#ffffff'); });
  s.getRange('B6').setNumberFormat('0%');
  s.getRange('B7:B8').setNumberFormat('$#,##0');
  s.setColumnWidth(1, 280);
}

/** Type visitors and ad spend here once a week. The rest is worked out. */
function weekly_(ss) {
  if (ss.getSheetByName('Weekly')) return; // never overwrite numbers you typed
  var s = ss.insertSheet('Weekly', 2);
  var rows = [['Week starting', 'Website visitors (from Analytics)', 'Ad spend', 'Requests', 'Visitors who sent a request', 'Ad cost per request']];
  for (var i = 0; i < 5; i++) {
    var r = i + 2;
    rows.push([i ? '=IF(A2="","",A2+' + (i * 7) + ')' : '', '', '',
      '=IF(A' + r + '="","",COUNTIFS(Leads!A2:A,">="&A' + r + ',Leads!A2:A,"<"&A' + r + '+7,Leads!B2:B,"SI-*",Leads!C2:C,"<>Spam or test"))',
      '=IFERROR(IF(B' + r + '="","",D' + r + '/B' + r + '),"")',
      '=IFERROR(IF(C' + r + '="","",C' + r + '/D' + r + '),"")']);
  }
  s.getRange(1, 1, rows.length, 6).setValues(rows);
  s.getRange(1, 1, 1, 6).setFontWeight('bold').setBackground('#12284b').setFontColor('#ffffff').setWrap(true);
  s.getRange('A2:A6').setNumberFormat('mmm d, yyyy');
  s.getRange('C2:C6').setNumberFormat('$#,##0');
  s.getRange('E2:E6').setNumberFormat('0.0%');
  s.getRange('F2:F6').setNumberFormat('$#,##0');
  s.setFrozenRows(1);
}

/* ---- helpers ---- */

function clean_(d) {
  var photos = Array.isArray(d.photos) ? d.photos.slice(0, MAX_PHOTOS) : [];
  return {
    id: text_(d.id, 60), name: text_(d.name, 100), phone: text_(d.phone, 30), email: text_(d.email, 150), zip: text_(d.zip, 5),
    service: text_(d.service, 60), description: text_(d.description, 3000), date: /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : '',
    contact: ['Email', 'Text', 'Call'].indexOf(d.contact) >= 0 ? d.contact : 'Email', visit: text_(d.visit, 60),
    source: text_(d.source, 100), medium: text_(d.medium, 100), campaign: text_(d.campaign, 100),
    landing: text_(d.landing, 200), referrer: text_(d.referrer, 300),
    photos: photos.filter(function (p) {
      return p && p.type === 'image/jpeg' && typeof p.data === 'string' && p.data.length < MAX_PHOTO_CHARS && p.data.indexOf('/9j/') === 0;
    })
  };
}

function check_(l) {
  if (!l.id) return 'id';
  if (!l.name) return 'name';
  if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(l.email)) return 'email';
  if (l.contact !== 'Email' && l.phone.replace(/\D/g, '').length < 10) return 'phone';
  if (!/^\d{5}$/.test(l.zip)) return 'zip';
  if (SERVICES.indexOf(l.service) < 0) return 'service';
  if (!l.description) return 'description';
  return '';
}

function text_(v, max) {
  return v === undefined || v === null ? '' : String(v).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);
}

/** Stops a value such as =IMPORTXML(...) from running if the cell is ever copied or reformatted. */
function safe_(v) { return /^[=+\-@\t]/.test(v) ? "'" + v : v; }

function leads_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Run setup() first.');
  return SpreadsheetApp.openById(id).getSheetByName('Leads');
}

function nextRef_() {
  var p = PropertiesService.getScriptProperties();
  var n = Number(p.getProperty('LAST_REF') || 1000) + 1;
  p.setProperty('LAST_REF', String(n));
  return 'SI-' + n;
}

function photoFolder_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* deleted, so make a new one */ } }
  var f = DriveApp.createFolder(BUSINESS + ' lead photos');
  p.setProperty('FOLDER_ID', f.getId());
  return f;
}

function savePhotos_(lead) {
  var folder = photoFolder_().createFolder(lead.ref + ' ' + lead.zip);
  lead.photos.forEach(function (p, i) {
    folder.createFile(Utilities.newBlob(Utilities.base64Decode(p.data), 'image/jpeg', lead.ref + '-' + (i + 1) + '.jpg'));
  });
  return folder.getUrl();
}

function owner_() { return NOTIFY_EMAIL || Session.getEffectiveUser().getEmail(); }

function notify_(lead, photoLink) {
  if (MailApp.getRemainingDailyQuota() < 5) return; // the row is still saved
  var sheetUrl = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')).getUrl();
  MailApp.sendEmail({
    to: owner_(), replyTo: lead.email, name: BUSINESS + ' website',
    subject: 'New request ' + lead.ref + ': ' + lead.service + ', ' + lead.zip,
    body: [
      lead.name + ' wants a reply by ' + lead.contact.toLowerCase() + '.', '',
      'Email: ' + lead.email, 'Phone: ' + (lead.phone || 'not given'),
      'ZIP: ' + lead.zip + (SERVICE_ZIPS.indexOf(lead.zip) >= 0 ? '' : ' (outside the planned area)'),
      'Service: ' + lead.service, 'Length of list: ' + (lead.visit || 'not sure'), 'Preferred date: ' + (lead.date || 'none given'), '',
      lead.description, '',
      lead.photos.length ? 'Photos: ' + (photoLink || 'could not be saved') : 'No photos.',
      'All leads: ' + sheetUrl
    ].join('\n')
  });
  if (SEND_CUSTOMER_RECEIPT) {
    MailApp.sendEmail({
      to: lead.email, name: BUSINESS, subject: 'We have your repair request (' + lead.ref + ')',
      body: 'Thank you for your request. A person will read it and reply.\n\n' +
        'This is not a booking yet. We are a new service, so please do not hold a day open until you hear from us.\n\n' + BUSINESS
    });
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
