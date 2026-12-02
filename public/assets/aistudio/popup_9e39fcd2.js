// popup.js — IVAC Visa Kit v17 console. Talks only to background.js, which relays to the page.

const $ = (id) => document.getElementById(id);
const qsa = (s) => [...document.querySelectorAll(s)];

const STAGE_ORDER = ['signin', 'otp', 'notice', 'appointment', 'nextstep', 'proceed',
                     'upload', 'confirm', 'mission', 'slot', 'payment'];

// The cookie domains that make up an IVAC login session (copied/pasted from the
// 🍪 Session dialog so a signed-in state can move between computers or profiles
// without logging in again).
const SESSION_DOMAINS = ['ivacbd.com', 'appointment.ivacbd.com', 'api.ivacbd.com'];

// This same document is used twice: as the toolbar popup, and inside the draggable
// in-page panel (panel.js frames it with #panel). A toolbar popup dies whenever the
// page takes focus, so the panel is the mode to prefer for a long run — but the code
// is identical either way, only the chrome differs.
const IN_PANEL = location.hash === '#panel';

// ------------------------------------------------------------------
//  i18n — English / বাংলা  (v15)
//  Static labels carry data-i18n / data-i18n-title / data-i18n-ph and are
//  repainted by applyLang(); dynamic strings go through t(key, vars).
//  The technical LOG stays in English on purpose (it is what support reads).
// ------------------------------------------------------------------
const I18N = {
    en: {
        profile: 'PROFILE', profRename: 'Rename this profile', profDelete: 'Delete this profile', profAdd: 'Add a new profile',
        detachTitle: 'Detach into a movable panel on the page',
        stage: 'STAGE', idle: 'IDLE', running: 'RUNNING', paused: 'PAUSED', done: 'DONE',
        tabRun: 'RUN', tabConfig: 'SETTINGS', tabLog: 'LOG', tabManual: 'MANUAL',
        manNote: 'Do one step yourself when the site is slow or the run skipped something. START on the RUN tab always continues from the page you are on.',
        mSignin: 'Sign in', mSigninSub: 'Fill phone + password and submit', mOtp: 'OTP verify', mVerify: 'VERIFY',
        mUpload: 'Upload all files', mUploadSub: 'Primary first, then the others', mSlot: 'Book slot', mSlotSub: 'One try on the next available date',
        mWorking: 'Working…', mBusyRun: 'A run is active — pause or stop it first.', mNoCreds: 'Enter phone + password on the RUN tab first.',
        mSigninOk: 'Sign-in submitted ✓', mOtpOk: 'OTP submitted ✓', mOtp6: 'Type the 6-digit OTP.',
        mUpDone: 'All {n} files uploaded ✓', mUpPart: '{d} of {n} uploaded — press again or use ⬆ on the file', mNoFiles: 'Add webfiles in CONFIG first.',
        mSlotOk: 'RESERVED {date} ✓ — payment opens next', mSlotFail: '{date}: {why} — next press tries {next}',
        switchBlocked: 'Stop the run before switching person.', switched: 'Now showing {name}',
        dlgOk: 'OK', dlgCancel: 'CANCEL', dlgYes: 'YES', dlgDelete: 'DELETE', dlgWipe: 'WIPE', dlgNew: 'NEW KEY',
        qAddName: 'Name for the new profile:', qRename: 'Rename this profile:',
        qDelete: 'Delete profile "{name}"?\nIts saved details and PDFs are removed.',
        qWipe: 'Wipe the CURRENT profile\'s saved details, timings and PDFs?',
        qNewKey: 'Generate a NEW client key?\nYou must re-enter it in the phone app.',
        signinPausedMsg: 'Login not completed — never retried by itself. Sign in on the page, or press RESUME to try once more.',
        restMsg: 'Too many recoveries — resting, then it continues by itself.',
        payAuto: 'Payment link copied automatically ✓',
        ckmTitle: 'IVAC Session', ckmNote: 'Copy your logged-in IVAC session to move it to another computer or profile, or paste a session you copied elsewhere to sign in instantly.',
        ckmCopyH: 'Copy session', ckmCopy: '⧉ COPY SESSION', ckmOutPh: 'Your session string appears here after COPY.',
        ckmPasteH: 'Paste session', ckmPaste: '⇪ PASTE SESSION', ckmInPh: 'Paste a session string here, then press PASTE SESSION.',
        ckBtn: 'Cookie',
        ckmCopied: 'Session copied to clipboard ✓', ckmNoCookies: 'No IVAC session found — sign in on the site first.',
        ckmWorking: 'Working…', ckmNoTab: 'Open appointment.ivacbd.com and sign in first, then copy.',
        ckmNoLogin: 'Copied, but no login was found — sign in on the IVAC tab, then copy again.',
        ckmCopiedManual: 'Session ready — copy the text below (clipboard was blocked).',
        ckmPasteCookies: 'Session restored ({n} cookies) ✓ — reload the IVAC tab.',
        ckmErr: 'Something went wrong: {e}',
        ckmPasteEmpty: 'Paste a session string first.', ckmPasteBad: 'That doesn\'t look like a valid session string.',
        ckmPasteOk: 'Session restored ✓ — the IVAC tab is reloading signed in.', ckmClipFail: 'Couldn\'t read the clipboard — paste into the box manually.',
        ckTitle: 'Saved checkpoint', ckResume: '⟲ RESUME FROM HERE', ckClear: 'DISCARD',
        ckBody: 'Stopped at <b>{stage}</b> · attempt <b>{attempt}</b> · cycle <b>{cycle}</b>{last}{files}',
        ckLast: ' · last date <b>{d}</b>', ckFiles: ' · {n} file(s) uploaded',
        ckWhy: { stopped: 'stopped by you', fatal: 'stopped on an error', license: 'licence problem', expired: 'too old', cleared: '' },
        phone: 'Phone', password: 'Password', sendOtp: 'SEND OTP', eyeTitle: 'Show / hide',
        otpHintIdle: 'OTP boxes unlock when the site asks for a code.',
        otpHintAsk: 'Enter the 6-digit code sent to {phone}.',
        otpHintSent: 'OTP submitted — continuing.', otpHintAuto: 'OTP received from phone — submitted automatically.',
        otpHintVerified: 'OTP verified ✓ — boxes cleared for the next code.',
        relayWaiting: 'Waiting for the OTP from your paired phone…', relayDone: '✓ Auto-filled from phone',
        start: '▶ START', runningBtn: '● RUNNING', pause: '❚❚ PAUSE', resume: '▶ RESUME', stop: '■ STOP',
        stAttempts: 'attempts', stCycle: 'cycle', stDates: 'dates', stNext: 'next in',
        trying: 'Trying', available: 'Available', turnstile: 'Turnstile', pace: 'Pace',
        noToken: 'no token', token: 'token',
        paceNormal: 'normal · {s}s gap', pace429: 'backing off · {s}s (429)', paceErr: 'slowed · {s}s (errors)',
        paceEmpty: 'calendar empty · {s}s', paceCool: 'cool-down · {s}s left', paceFull: 'normal · {s}s gap',
        payGw: '💳 Payment gateway', open: 'OPEN', payCopy: 'COPY', payCopied: 'COPIED ✓', payPh: 'webview_url appears here on capture',
        alhamdulillah: 'Alhamdulillah', wonText: 'Reserved {date}', wonPay: ' — pay within {m} min',
        secBooking: 'Booking', mission: 'Mission', center: 'IVAC center', loadCenters: 'LOAD CENTERS FROM SESSION',
        prefDates: 'Preferred dates — tried first, others still rotate',
        dpPh: 'Click to pick up to 4 dates', dpHint: 'Pick {left} more', dpFull: 'Maximum {n} dates selected', dpClear: 'CLEAR', dpDone: 'DONE',
        dpDow: 'Sat,Sun,Mon,Tue,Wed,Thu,Fri',
        secPolite: 'Request pacing (advanced)', rrGap: 'Gap (seconds)', rlGap: '429 wait (seconds)', months: 'Months to scan',
        minGap: 'Min gap (seconds)', cdCount: 'Cool-down after (429s)', cdMin: 'Cool-down (minutes)',
        stageNow: 'Current step', themeTitle: 'Light / dark theme', secPair: 'Phone OTP (pairing)', alertsAll: '— same for every profile',
        slotPrimary: 'Primary applicant', slotOther: 'Applicant {n}', fEmpty: 'No file yet', fAdd: '+ ADD', fReplace: 'REPLACE', fRemove: 'Remove', fBig: 'over 500 KB — the site will reject it', filesOf: '{name}', fAdded: '{name} added ✓',
        politeNote: 'Slot dates are tried right away when the calendar opens, then exactly every gap (20 s). Only a 429 waits longer (doubles, honours Retry-After) and repeated 429s cool down. Sign-in is tried ONCE — it is never retried by itself. Every step after login keeps retrying by itself (a failed step after 3 s; a webfile that is not accepted keeps being retried).',
        secFiles: 'Webfiles', pdf1: '1 · Primary applicant webfile (PDF, ≤500KB)',
        pdf2: '2 · Other applicants — up to 3 (max 4 files in total)',
        noFiles: 'No PDF queued — you can also upload on the page.', queueEmpty: 'queue empty',
        queueInfo: '{n} file(s) — uploaded top to bottom, then CONFIRM', primary: 'primary', applicant: 'applicant {n}',
        clearQueue: 'CLEAR QUEUE',
        secAuto: 'Automation', tSignin: 'Auto sign-in', tOtp: 'Auto OTP fill', tDismiss: 'Auto close popups', tNav: 'Auto navigate',
        tUpload: 'Auto upload PDF', tMission: 'Auto mission/center', tSlot: 'Auto slot rotation', tApi: 'API mode (no UI clicks)',
        secAlerts: 'Alerts', alertLang: 'Alert language', alertSound: 'Sound', alertTest: 'TEST',
        upTitle: 'Webfiles', upEmpty: 'No webfile queued — add up to 4 in CONFIG (1 primary + 3 others).',
        upSite: 'site shows {n}', upBtn: 'Upload this file now', upAllDone: 'All {n} webfiles uploaded ✓ — moving to the next step',
        upNeedPrimary: 'Upload the primary applicant (file 1) first.', upNotPage: 'Open the webfile upload page first.',
        upPausedMsg: 'Upload not accepted yet — it keeps trying; you can also press ⬆ next to the file.',
        maxFiles: 'Max 4 files (1 primary + 3 others) — {name} not added.',
        fileWarnTitle: 'Not accepted — only 4 files allowed (1 primary + 3 others).',
        fileWarnNames: 'Not added: {names}',
        ust: { pending: 'Waiting', uploading: 'Uploading', done: '✓ Done', failed: '✕ Failed', check: 'Check' },
        volume: 'Volume', sndOtp: 'OTP sent — chime', sndSlot: 'Slot check starts — alarm bell ×1', sndPay: 'Payment page opens — alarm bell ×3',
        otpRelayTitle: '📲 Phone OTP auto-fill',
        otpRelayNote: 'Install the companion Android app and pair it with this client key. The login OTP then fills in automatically; if it doesn\'t arrive, just type it in the boxes. Each computer has its own key, so codes never cross between clients.',
        clientKey: 'Client key',
        secTools: 'Tools', tDetect: 'DETECT STAGE', tScan: 'SCAN DATES', tStatus: 'STATUS', tToken: 'FRESH TOKEN', tClose: 'CLOSE POPUPS', tWipe: 'WIPE PROFILE',
        fAll: 'ALL', fErr: 'ERR', clear: 'CLEAR',
        openSite: 'Open appointment.ivacbd.com to begin.', openSiteReopen: 'Open appointment.ivacbd.com, then reopen this popup.',
        stopped: 'Stopped.', stoppedErr: 'Stopped on an error.', connEngine: 'engine v{v}', noTab: 'no IVAC tab',
        pausedMsg: 'Paused — press RESUME to continue from here.', coolMsg: 'Cooling down after repeated 429s — resumes by itself.',
        resumedMsg: 'Resumed from the checkpoint — continuing at {stage}.',
        st: { signin: 'Sign in', otp: 'OTP', notice: 'Notices', appointment: 'Take appointment', nextstep: 'Next step',
              proceed: 'Confirm to continue',
              upload: 'Upload webfile', confirm: 'Confirm details', mission: 'Mission & center', slot: 'Slot round-robin',
              payment: 'Payment', unknown: 'Waiting for page', reserved: 'Reserved' },
        sm: { signin: 'Filling the sign-in form…', otp: 'Waiting for the SMS OTP…', notice: 'Dismissing the notice popup…',
              appointment: 'Opening “Take Your Appointment”…', nextstep: 'Clicking “Next Step”…',
              proceed: 'Pressing Confirm on “Confirm to continue”…', upload: 'Uploading the webfile PDF…',
              confirm: 'Confirming details…', mission: 'Choosing mission & IVAC center…', slot: 'Round-robin over available dates…',
              payment: 'Payment gateway reached 🎉', unknown: 'Waiting for the page…' }
    },
    bn: {
        profile: 'প্রোফাইল', profRename: 'প্রোফাইলের নাম বদলান', profDelete: 'প্রোফাইল মুছুন', profAdd: 'নতুন প্রোফাইল যোগ করুন',
        detachTitle: 'পেজের উপর সরানো-যায় এমন প্যানেলে খুলুন',
        stage: 'ধাপ', idle: 'বন্ধ', running: 'চলছে', paused: 'বিরতি', done: 'সম্পন্ন',
        tabRun: 'চালান', tabConfig: 'সেটিং', tabLog: 'লগ', tabManual: 'ম্যানুয়াল',
        manNote: 'সাইট ধীর হলে বা কোনো ধাপ বাদ পড়লে এখান থেকে নিজে একটি ধাপ করুন। চালান ট্যাবের "শুরু" সবসময় যে পেজে আছেন সেখান থেকেই চলে।',
        mSignin: 'সাইন ইন', mSigninSub: 'ফোন + পাসওয়ার্ড বসিয়ে জমা দিন', mOtp: 'OTP যাচাই', mVerify: 'যাচাই',
        mUpload: 'সব ফাইল আপলোড', mUploadSub: 'আগে প্রধান, তারপর বাকিগুলো', mSlot: 'স্লট বুক', mSlotSub: 'পরের খালি তারিখে একবার চেষ্টা',
        mWorking: 'কাজ চলছে…', mBusyRun: 'অটোমেশন চলছে — আগে বিরতি দিন বা থামান।', mNoCreds: 'আগে চালান ট্যাবে ফোন নম্বর ও পাসওয়ার্ড দিন।',
        mSigninOk: 'সাইন-ইন জমা হয়েছে ✓', mOtpOk: 'OTP জমা হয়েছে ✓', mOtp6: '৬ সংখ্যার OTP লিখুন।',
        mUpDone: '{n}টি ফাইলই আপলোড হয়েছে ✓', mUpPart: '{n}টির মধ্যে {d}টি হয়েছে — আবার চাপুন বা ফাইলের পাশে ⬆ চাপুন', mNoFiles: 'আগে সেটিংসে ওয়েবফাইল দিন।',
        mSlotOk: '{date} বুক হয়েছে ✓ — এরপর পেমেন্ট খুলবে', mSlotFail: '{date}: {why} — পরের চাপে {next}',
        switchBlocked: 'ব্যক্তি বদলানোর আগে অটোমেশন থামান।', switched: 'এখন দেখাচ্ছে: {name}',
        dlgOk: 'ঠিক আছে', dlgCancel: 'বাতিল', dlgYes: 'হ্যাঁ', dlgDelete: 'মুছুন', dlgWipe: 'মুছে ফেলুন', dlgNew: 'নতুন কী',
        qAddName: 'নতুন প্রোফাইলের নাম:', qRename: 'প্রোফাইলের নতুন নাম:',
        qDelete: '"{name}" প্রোফাইলটি মুছবেন?\nএর সব তথ্য ও PDF মুছে যাবে।',
        qWipe: 'এই প্রোফাইলের সব তথ্য, টাইমিং আর PDF মুছে ফেলবেন?',
        qNewKey: 'নতুন ক্লায়েন্ট কী বানাবেন?\nফোনের অ্যাপে নতুন কীটি আবার দিতে হবে।',
        signinPausedMsg: 'লগইন হয়নি — নিজে থেকে আবার চেষ্টা হবে না। পেজে নিজে সাইন ইন করুন, অথবা আরেকবার চেষ্টা করাতে RESUME চাপুন।',
        restMsg: 'বারবার রিকভারি — কিছুক্ষণ বিরতি, তারপর নিজে থেকেই চলবে।',
        payAuto: 'পেমেন্ট লিংক নিজে থেকেই কপি হয়েছে ✓',
        ckmTitle: 'IVAC সেশন', ckmNote: 'লগইন করা IVAC সেশন কপি করে অন্য কম্পিউটার বা প্রোফাইলে নিন, অথবা অন্য জায়গা থেকে কপি করা সেশন পেস্ট করে সাথে সাথে লগইন করুন।',
        ckmCopyH: 'সেশন কপি', ckmCopy: '⧉ সেশন কপি', ckmOutPh: 'COPY চাপলে আপনার সেশন স্ট্রিং এখানে আসবে।',
        ckmPasteH: 'সেশন পেস্ট', ckmPaste: '⇪ সেশন পেস্ট', ckmInPh: 'এখানে সেশন স্ট্রিং পেস্ট করে PASTE চাপুন।',
        ckBtn: 'কুকি',
        ckmCopied: 'সেশন ক্লিপবোর্ডে কপি হয়েছে ✓', ckmNoCookies: 'কোনো IVAC সেশন নেই — আগে সাইটে লগইন করুন।',
        ckmWorking: 'কাজ চলছে…', ckmNoTab: 'আগে appointment.ivacbd.com খুলে লগইন করুন, তারপর কপি করুন।',
        ckmNoLogin: 'কপি হয়েছে, কিন্তু লগইন পাওয়া যায়নি — IVAC ট্যাবে লগইন করে আবার কপি করুন।',
        ckmCopiedManual: 'সেশন তৈরি — নিচের লেখাটি কপি করুন (ক্লিপবোর্ড ব্লক ছিল)।',
        ckmPasteCookies: 'সেশন ফিরে এসেছে ({n}টি কুকি) ✓ — IVAC ট্যাব রিলোড করুন।',
        ckmErr: 'সমস্যা হয়েছে: {e}',
        ckmPasteEmpty: 'আগে একটি সেশন স্ট্রিং পেস্ট করুন।', ckmPasteBad: 'এটি বৈধ সেশন স্ট্রিং মনে হচ্ছে না।',
        ckmPasteOk: 'সেশন ফিরে এসেছে ✓ — IVAC ট্যাব লগইন অবস্থায় রিলোড হচ্ছে।', ckmClipFail: 'ক্লিপবোর্ড পড়া যায়নি — বক্সে নিজে পেস্ট করুন।',
        ckTitle: 'সংরক্ষিত চেকপয়েন্ট', ckResume: '⟲ এখান থেকে আবার চালান', ckClear: 'বাতিল',
        ckBody: 'থেমেছে <b>{stage}</b> ধাপে · চেষ্টা <b>{attempt}</b> · সাইকেল <b>{cycle}</b>{last}{files}',
        ckLast: ' · শেষ তারিখ <b>{d}</b>', ckFiles: ' · {n}টি ফাইল আপলোড হয়েছে',
        ckWhy: { stopped: 'আপনি থামিয়েছেন', fatal: 'সমস্যায় থেমেছে', license: 'লাইসেন্স সমস্যা', expired: 'অনেক পুরনো', cleared: '' },
        phone: 'ফোন নম্বর', password: 'পাসওয়ার্ড', sendOtp: 'OTP পাঠান', eyeTitle: 'দেখান / লুকান',
        otpHintIdle: 'সাইট কোড চাইলে OTP বক্স চালু হবে।',
        otpHintAsk: '{phone} নম্বরে পাঠানো ৬ সংখ্যার কোড লিখুন।',
        otpHintSent: 'OTP জমা হয়েছে — কাজ চলছে।', otpHintAuto: 'ফোন থেকে OTP এসেছে — নিজে থেকেই জমা হয়েছে।',
        otpHintVerified: 'OTP যাচাই হয়েছে ✓ — পরের কোডের জন্য বক্স খালি করা হলো।',
        relayWaiting: 'পেয়ার করা ফোন থেকে OTP-র অপেক্ষা…', relayDone: '✓ ফোন থেকে বসানো হয়েছে',
        start: '▶ শুরু', runningBtn: '● চলছে', pause: '❚❚ বিরতি', resume: '▶ আবার চালান', stop: '■ থামান',
        stAttempts: 'চেষ্টা', stCycle: 'সাইকেল', stDates: 'তারিখ', stNext: 'পরেরটি',
        trying: 'চেষ্টা চলছে', available: 'খালি তারিখ', turnstile: 'যাচাই টোকেন', pace: 'গতি',
        noToken: 'টোকেন নেই', token: 'টোকেন',
        paceNormal: 'স্বাভাবিক · {s} সেকেন্ড', pace429: 'ধীরে · {s} সেকেন্ড (429)', paceErr: 'ধীরে · {s} সেকেন্ড (ত্রুটি)',
        paceEmpty: 'ক্যালেন্ডার খালি · {s} সেকেন্ড', paceCool: 'বিরতি · আর {s} সেকেন্ড', paceFull: 'স্বাভাবিক · {s} সেকেন্ড',
        payGw: '💳 পেমেন্ট গেটওয়ে', open: 'খুলুন', payCopy: 'কপি', payCopied: 'কপি হয়েছে ✓', payPh: 'পেমেন্ট লিংক ধরা পড়লে এখানে দেখাবে',
        alhamdulillah: 'আলহামদুলিল্লাহ', wonText: '{date} বুক হয়েছে', wonPay: ' — {m} মিনিটের মধ্যে পেমেন্ট করুন',
        secBooking: 'বুকিং', mission: 'মিশন', center: 'IVAC সেন্টার', loadCenters: 'সেশন থেকে সেন্টার লোড করুন',
        prefDates: 'পছন্দের তারিখ — আগে চেষ্টা হবে, বাকিগুলোও ঘুরবে',
        dpPh: 'সর্বোচ্চ ৪টি তারিখ বাছতে ক্লিক করুন', dpHint: 'আরও {left}টি বাছতে পারবেন', dpFull: 'সর্বোচ্চ {n}টি তারিখ বাছাই হয়েছে', dpClear: 'মুছুন', dpDone: 'ঠিক আছে',
        dpDow: 'শনি,রবি,সোম,মঙ্গল,বুধ,বৃহঃ,শুক্র',
        secPolite: 'রিকোয়েস্টের গতি (উন্নত)', rrGap: 'বিরতি (সেকেন্ড)', rlGap: '429 পেলে অপেক্ষা (সেকেন্ড)', months: 'কত মাস খুঁজবে',
        minGap: 'ন্যূনতম বিরতি (সেকেন্ড)', cdCount: 'কতবার 429 পরে বিরতি', cdMin: 'বিরতি (মিনিট)',
        stageNow: 'এখন যে ধাপে আছে', themeTitle: 'হালকা / গাঢ় থিম', secPair: 'ফোন থেকে OTP (পেয়ারিং)', alertsAll: '— সব প্রোফাইলের জন্য একই',
        slotPrimary: 'প্রধান আবেদনকারী', slotOther: 'আবেদনকারী {n}', fEmpty: 'এখনো ফাইল নেই', fAdd: '+ যোগ করুন', fReplace: 'বদলান', fRemove: 'মুছুন', fBig: '৫০০ KB-এর বেশি — সাইট নেবে না', filesOf: '{name}', fAdded: '{name} যোগ হয়েছে ✓',
        politeNote: 'ক্যালেন্ডার খুললেই সাথে সাথে তারিখ চেষ্টা হয়, তারপর ঠিক প্রতি বিরতিতে (২০ সেকেন্ড)। শুধু 429 পেলে বেশি অপেক্ষা করে (দ্বিগুণ, Retry-After মানে), বারবার 429 পেলে বিরতি নেয়। সাইন-ইন শুধু একবার চেষ্টা হয় — নিজে থেকে আবার চেষ্টা হয় না। লগইনের পরের প্রতিটি ধাপ নিজে থেকেই বারবার চেষ্টা করে (কোনো ধাপ ব্যর্থ হলে ৩ সেকেন্ড পর; ওয়েবফাইল না নিলে বারবার আবার চেষ্টা)।',
        secFiles: 'ওয়েবফাইল', pdf1: '১ · প্রধান আবেদনকারীর ওয়েবফাইল (PDF, ≤৫০০KB)',
        pdf2: '২ · অন্য আবেদনকারী — সর্বোচ্চ ৩টি (মোট ৪টি ফাইল)',
        noFiles: 'কোনো PDF নেই — পেজেও আপলোড করতে পারেন।', queueEmpty: 'সারি খালি',
        queueInfo: '{n}টি ফাইল — উপর থেকে নিচে আপলোড, তারপর CONFIRM', primary: 'প্রধান', applicant: 'আবেদনকারী {n}',
        clearQueue: 'সারি খালি করুন',
        secAuto: 'অটোমেশন', tSignin: 'অটো সাইন-ইন', tOtp: 'অটো OTP', tDismiss: 'পপআপ বন্ধ', tNav: 'অটো নেভিগেট',
        tUpload: 'অটো PDF আপলোড', tMission: 'অটো মিশন/সেন্টার', tSlot: 'অটো স্লট ঘোরানো', tApi: 'API মোড (ক্লিক ছাড়া)',
        secAlerts: 'সতর্কবার্তা', alertLang: 'সতর্কবার্তার ভাষা', alertSound: 'শব্দ', alertTest: 'পরীক্ষা',
        upTitle: 'ওয়েবফাইল', upEmpty: 'কোনো ওয়েবফাইল নেই — সেটিংসে সর্বোচ্চ ৪টি দিন (১টি প্রধান + ৩টি অন্য)।',
        upSite: 'সাইটে {n} জন', upBtn: 'এই ফাইলটি এখনই আপলোড করুন', upAllDone: '{n}টি ওয়েবফাইলই আপলোড হয়েছে ✓ — পরের ধাপে যাচ্ছে',
        upNeedPrimary: 'আগে প্রধান আবেদনকারীর ফাইল (১ নম্বর) আপলোড করুন।', upNotPage: 'আগে ওয়েবফাইল আপলোড পেজ খুলুন।',
        upPausedMsg: 'ফাইল এখনো নেয়নি — নিজে থেকেই চেষ্টা চলছে; চাইলে ফাইলের পাশে ⬆ চাপুন।',
        maxFiles: 'সর্বোচ্চ ৪টি ফাইল (১টি প্রধান + ৩টি অন্য) — {name} যোগ হয়নি।',
        fileWarnTitle: 'গ্রহণ করা হয়নি — শুধু ৪টি ফাইল নেওয়া হয় (১টি প্রধান + ৩টি অন্য)।',
        fileWarnNames: 'যোগ হয়নি: {names}',
        ust: { pending: 'অপেক্ষায়', uploading: 'আপলোড হচ্ছে', done: '✓ সম্পন্ন', failed: '✕ ব্যর্থ', check: 'যাচাই' },
        volume: 'ভলিউম', sndOtp: 'OTP পাঠানো হলে — চাইম', sndSlot: 'স্লট খোঁজা শুরু — অ্যালার্ম বেল ×১', sndPay: 'পেমেন্ট পেজ খুললে — অ্যালার্ম বেল ×৩',
        otpRelayTitle: '📲 ফোন থেকে অটো OTP',
        otpRelayNote: 'সঙ্গী অ্যান্ড্রয়েড অ্যাপটি ইনস্টল করে এই ক্লায়েন্ট কী দিয়ে পেয়ার করুন। লগইনের OTP তখন নিজে থেকেই বসে যাবে; না এলে বক্সে নিজে লিখুন। প্রতিটি কম্পিউটারের নিজস্ব কী, তাই এক জনের কোড অন্য জনের কাছে যায় না।',
        clientKey: 'ক্লায়েন্ট কী',
        secTools: 'টুলস', tDetect: 'ধাপ শনাক্ত', tScan: 'তারিখ স্ক্যান', tStatus: 'অবস্থা', tToken: 'নতুন টোকেন', tClose: 'পপআপ বন্ধ', tWipe: 'প্রোফাইল মুছুন',
        fAll: 'সব', fErr: 'ত্রুটি', clear: 'মুছুন',
        openSite: 'শুরু করতে appointment.ivacbd.com খুলুন।', openSiteReopen: 'appointment.ivacbd.com খুলে আবার এই প্যানেল খুলুন।',
        stopped: 'থামানো হয়েছে।', stoppedErr: 'সমস্যার কারণে থেমেছে।', connEngine: 'ইঞ্জিন v{v}', noTab: 'IVAC ট্যাব নেই',
        pausedMsg: 'বিরতিতে আছে — এখান থেকেই চালাতে RESUME চাপুন।', coolMsg: 'বারবার 429 — কিছুক্ষণ বিরতি, নিজে থেকেই আবার চলবে।',
        resumedMsg: 'চেকপয়েন্ট থেকে আবার চলছে — {stage} ধাপ।',
        st: { signin: 'সাইন ইন', otp: 'OTP', notice: 'নোটিশ', appointment: 'অ্যাপয়েন্টমেন্ট নিন', nextstep: 'পরের ধাপ',
              proceed: 'চালিয়ে যেতে নিশ্চিত',
              upload: 'ওয়েবফাইল আপলোড', confirm: 'তথ্য নিশ্চিত', mission: 'মিশন ও সেন্টার', slot: 'স্লট খোঁজা',
              payment: 'পেমেন্ট', unknown: 'পেজের অপেক্ষা', reserved: 'বুক হয়েছে' },
        sm: { signin: 'সাইন-ইন ফর্ম পূরণ হচ্ছে…', otp: 'SMS OTP-র অপেক্ষা…', notice: 'নোটিশ পপআপ বন্ধ করা হচ্ছে…',
              appointment: '“Take Your Appointment” খোলা হচ্ছে…', nextstep: '“Next Step” চাপা হচ্ছে…',
              proceed: '“Confirm to continue”-এ Confirm চাপা হচ্ছে…', upload: 'ওয়েবফাইল PDF আপলোড হচ্ছে…',
              confirm: 'তথ্য নিশ্চিত করা হচ্ছে…', mission: 'মিশন ও IVAC সেন্টার বাছাই হচ্ছে…', slot: 'খালি তারিখগুলো পালাক্রমে চেষ্টা হচ্ছে…',
              payment: 'পেমেন্ট গেটওয়েতে পৌঁছেছে 🎉', unknown: 'পেজের অপেক্ষা…' }
    }
};
let LANG = 'en';
function t(key, vars) {
    const dict = I18N[LANG] || I18N.en;
    let v = key.split('.').reduce((o, k) => (o && o[k] != null ? o[k] : null), dict);
    if (v == null) v = key.split('.').reduce((o, k) => (o && o[k] != null ? o[k] : null), I18N.en);
    if (v == null) return key;
    return String(v).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
}
function applyLang(lang) {
    LANG = I18N[lang] ? lang : 'en';
    document.documentElement.lang = LANG;
    document.body.classList.toggle('lang-bn', LANG === 'bn');
    qsa('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    qsa('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
    qsa('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    qsa('#langSw button').forEach(b => b.classList.toggle('on', b.dataset.lang === LANG));
    // repaint the dynamic bits that carry text
    if (typeof repaintDynamic === 'function') repaintDynamic();
}

const UI = {
    running: false,
    stage: null,
    attempts: 0,
    cycle: 0,
    dates: [],
    files: [],          // {name, mime, b64, primary} — the ACTIVE profile's queue
    logs: [],
    filter: 'all',
    countdown: null,
    awaitingOtp: false,
    paused: false,
    pauseReason: '',
    pauseUntil: 0,
    pauseTimer: null,
    checkpoint: null,
    connVer: null,
    stageMsgKey: 'openSite',
    up: null,                  // last upload state from the engine {files, count, allDone}
    upBusy: {},                // slot → true while a manual ⬆ is in flight
    autoNextPending: false,   // which translated message the rail shows (null = raw engine text)
    sound: true
};

// ------------------------------------------------------------------
//  storage keys
// ------------------------------------------------------------------
const PROFILES_KEY = 'visaAutomatorProfiles';   // { active, order:[id], sets:{ id:{name,cfg,toggles,files} } }
const OTP_KEY      = 'visaAutomatorOtp';         // { pairCode, relay }
const LEGACY_CFG   = 'visaAutomatorCfg';         // pre-profiles single config
const LEGACY_FILES = 'visaAutomatorFiles';       // pre-profiles single PDF queue

// Which DOM fields make up a profile. Same ids as the inputs.
const CFG_KEYS = ['phone', 'password', 'mission', 'center', 'prefDates',
                  'rrDelay', 'rlDelay', 'scanMonths', 'minGap', 'cdCount', 'cdMin'];
const TOGGLES  = ['tSignin', 'tOtp', 'tDismiss', 'tNav', 'tUpload', 'tMission', 'tSlot', 'tApi'];

const DEFAULT_NUMS = { rrDelay: '20000', rlDelay: '25000', scanMonths: '2', minGap: '8000', cdCount: '4', cdMin: '3' };
// v19: these three are stored in milliseconds (as before) but shown and typed in SECONDS.
const MS_KEYS = ['rrDelay', 'rlDelay', 'minGap'];
function msToUi(v) { const n = Number(v); return isFinite(n) && n > 0 ? String(Math.round(n / 100) / 10) : ''; }
function uiToMs(v) { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n > 0 ? String(Math.round(n * 1000)) : ''; }
function fieldMs(id, def) { return parseInt(uiToMs($(id).value), 10) || def; }
const UI_LANG_KEY = 'visaUiLang';
const SOUND_KEY = 'visaAlertSound';

// ------------------------------------------------------------------
//  Canonical mission + centre names (ported from the Normal tool) and the
//  tolerant name matcher it uses. These let us AUTO-VERIFY what the user typed:
//  a mission/centre is corrected to its official spelling (incl. the
//  Chattogram↔Chittagong variant) before a run, or flagged if it's unknown.
// ------------------------------------------------------------------
const MISSIONS = ['Dhaka', 'Rajshahi', 'Chittagong', 'Sylhet', 'Khulna'];
const CENTRES  = ['IVAC, Dhaka (JFP)', 'IVAC, Rajshahi', 'IVAC, Chittagong', 'IVAC, Sylhet', 'IVAC, Khulna'];
// Extra valid centre names discovered live via LOAD CENTERS (per mission).
let LIVE_CENTRES = [];

// lowercase, canonicalise Chittagong↔Chattogram, keep alphanumerics only
function normalizeName(str) {
    let s = String(str == null ? '' : str).toLowerCase();
    s = s.replace(/chattogram|chottogram|chattagram/g, 'chittagong');
    return s.replace(/[^a-z0-9]+/g, '');
}
// true when a page/typed label and a wanted value refer to the same place
function matchName(a, b) {
    const x = normalizeName(a), y = normalizeName(b);
    if (!x || !y) return false;
    return x === y || x.indexOf(y) !== -1 || y.indexOf(x) !== -1;
}
// resolve a typed value to its canonical spelling from a list, or null
function resolveName(typed, list) {
    if (!typed) return null;
    const exact = list.find(n => normalizeName(n) === normalizeName(typed));
    if (exact) return exact;
    const loose = list.find(n => matchName(n, typed));
    return loose || null;
}

// The whole multi-profile store, held in memory and mirrored to storage. Each
// profile is a fully isolated set — its own phone/password ("number pass"),
// mission/center, timings, toggles, and PDF queue — so switching Person 1 → Person 2
// swaps everything at once, and every field survives a reload.
let PROFILES = null;
let OTP = { pairCode: '', relay: true };

// ------------------------------------------------------------------
//  messaging
// ------------------------------------------------------------------
function call(action, data, timeout) {
    return new Promise((resolve) => {
        chrome.runtime.sendMessage({ action, data: data || {}, timeout }, (res) => {
            if (chrome.runtime.lastError) {
                resolve({ success: false, error: chrome.runtime.lastError.message });
                return;
            }
            resolve(res || { success: false, error: 'No response' });
        });
    });
}

// Unwrap the double envelope: background → content → page each add a layer.
async function page(action, data, timeout) {
    const r = await call(action, data, timeout);
    if (!r.success) return { ok: false, error: r.error };
    return { ok: true, data: r.result };
}

// ------------------------------------------------------------------
//  log
// ------------------------------------------------------------------
// The LOG tab is gone (v15.4). Lines are still kept per person in memory and
// the last few are shown under the MANUAL buttons, so tool results stay visible.
function logLine(kind, message) {
    const k = String(kind || 'INFO').toUpperCase();
    if (k === 'NET') return;                       // network chatter: not useful on screen
    UI.logs.push({ k, message: String(message), ts: Date.now() });
    if (UI.logs.length > 200) UI.logs.shift();
    renderLog();
}

function logClass(k) {
    if (k === 'OK') return 'ok';
    if (k === 'ERR' || k === 'ERROR') return 'err';
    if (k === 'WARN') return 'warn';
    if (k === 'NET') return 'net';
    return 'info';
}

function renderLog() {
    const box = $('mResult');
    if (!box) return;
    const last = UI.logs.slice(-3);
    box.innerHTML = last.map(l =>
        '<div class="mr ' + logClass(l.k) + '"><span class="t">' +
        new Date(l.ts).toLocaleTimeString('en-GB', { hour12: false }) + '</span>' + esc(l.message) + '</div>').join('');
}
function esc(s) {
    return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// ------------------------------------------------------------------
//  header + rail
// ------------------------------------------------------------------
function setConn(state, text) {
    $('connDot').className = 'dot ' + state;
    $('connDot').title = text;
}

// Stage bar + hero. `msg` from the engine is English; when the stage is known we
// show our translated message instead so the hero follows the chosen language.
function setStage(stage, msg) {
    UI.stage = stage;
    const at = STAGE_ORDER.indexOf(stage);
    qsa('.seg').forEach(n => {
        const i = STAGE_ORDER.indexOf(n.dataset.stage);
        n.className = 'seg' + (at >= 0 && i < at ? ' done' : (i === at ? (stage === 'payment' ? ' done' : ' now') : ''));
    });
    $('stageName').textContent = stageLabel(stage);
    if (stage && I18N.en.sm[stage]) { UI.stageMsgKey = 'sm.' + stage; $('stageMsg').textContent = t('sm.' + stage); }
    else if (msg) { UI.stageMsgKey = null; $('stageMsg').textContent = msg; }
}
// v17: steps are numbered 1–10 — "3. Notices". Unknown / non-rail stages show no number.
function stageLabel(stage) {
    if (!stage) return '—';
    const i = STAGE_ORDER.indexOf(stage);
    return (i >= 0 ? (i + 1) + '. ' : '') + t('st.' + stage);
}
function paintRailTitles() {
    qsa('.seg').forEach(n => {
        const i = STAGE_ORDER.indexOf(n.dataset.stage);
        n.title = (i + 1) + '. ' + t('st.' + n.dataset.stage);
    });
}
function setStageMsgKey(key, vars) {
    UI.stageMsgKey = key; UI.stageMsgVars = vars || null;
    $('stageMsg').textContent = t(key, vars);
}
function setRawStageMsg(text) { UI.stageMsgKey = null; $('stageMsg').textContent = text; }

// Everything with text that isn't a static data-i18n label.
function repaintDynamic() {
    if ($('dpChips')) dpRender();
    paintRailTitles();
    if (UI.stage) $('stageName').textContent = stageLabel(UI.stage);
    if (UI.stageMsgKey) $('stageMsg').textContent = t(UI.stageMsgKey, UI.stageMsgVars);
    setRunning(UI.running);
    setPaused(UI.paused, UI.pauseReason, UI.pauseUntil, true);
    renderFiles();
    renderCheckpoint();
    renderUploads();
    if (!UI.awaitingOtp) $('otpHint').textContent = t(UI.otpHintKey || 'otpHintIdle');
    if (!$('tsState').classList.contains('good')) $('tsState').textContent = t('noToken');
    if (UI.connVer) setConn('on', t('connEngine', { v: UI.connVer }));
}

// ------------------------------------------------------------------
//  round-robin readouts
// ------------------------------------------------------------------
function startCountdown(ms) {
    clearInterval(UI.countdown);
    let left = Math.ceil(ms / 1000);
    $('stNext').textContent = left + 's';
    UI.countdown = setInterval(() => {
        left--;
        if (left <= 0) { clearInterval(UI.countdown); $('stNext').textContent = '—'; return; }
        $('stNext').textContent = left + 's';
    }, 1000);
}

function setDates(list) {
    UI.dates = list || [];
    $('stDates').textContent = UI.dates.length;
    $('rrList').textContent = UI.dates.length ? UI.dates.join(', ') : '—';
    $('rrList').className = 'wrap' + (UI.dates.length ? '' : ' muted');
}

// ------------------------------------------------------------------
//  events streamed up from the page engine (and the OTP relay)
// ------------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.action !== 'pageEvent') return;
    const p = msg.payload || {};

    switch (msg.type) {
        case 'ready':
            UI.connVer = p.version || '?';
            setConn('on', t('connEngine', { v: UI.connVer }));
            logLine('OK', 'Engine connected');
            break;

        // ---- v15: pause / resume / checkpoint / alerts ----
        case 'paused':
            setPaused(true, p.reason, p.until || 0);
            break;
        case 'resumed':
            setPaused(false);
            if (['signin_failed', 'credentials', 'paused', 'turnstile'].includes($('alertBar').dataset.code)) {
                $('alertBar').classList.remove('show');
            }
            break;
        case 'resumedFromCheckpoint':
            setRunning(true);
            if (p.attempt != null) { UI.attempts = p.attempt; $('stAttempts').textContent = p.attempt; }
            if (p.cycle != null) { UI.cycle = p.cycle; $('stCycle').textContent = p.cycle; }
            setStageMsgKey('resumedMsg', { stage: t('st.' + (p.stage || 'unknown')) });
            break;
        case 'checkpoint':
            // From background.js (public view) — or raw from the engine (progress only).
            if (p && p.progress !== undefined) { UI.checkpoint = p; renderCheckpoint(); }
            break;
        case 'alert':
            if (p && p.title) showAlert(p);          // background's rendered version only
            break;
        case 'uploadState':
            scheduleRtSave();
            UI.up = p;
            renderUploads();
            break;
        case 'uploadsComplete':
            logLine('OK', 'All ' + (p.total || '') + ' webfile(s) on the site' + (p.count != null ? ' (' + p.count + ' applicants)' : ''));
            setRawStageMsg(t('upAllDone', { n: p.total || (UI.up && UI.up.files.length) || '' }));
            // Uploaded by hand with no run going → start it so it confirms and moves on.
            if (p.manual && !UI.running) { UI.autoNextPending = true; setTimeout(() => { if (!UI.running) start(); }, 600); }
            break;
        case 'sound':
            // Only sent when the offscreen player couldn't start — play it here.
            playFallback(p.sound, p.times, p.volume);
            break;
        case 'otpVerified':
            clearOtpBoxes();
            enableOtp(false);
            UI.awaitingOtp = false;
            UI.otpHintKey = 'otpHintVerified';
            $('otpHint').textContent = t('otpHintVerified');
            $('otpHint').classList.remove('live');
            break;

        case 'log':
            logLine(p.kind, p.message);
            break;

        case 'stage':
            setStage(p.step, p.msg);
            if (p.step === 'payment') $('payCard').classList.add('live');
            // v17: a run started from the other console (toolbar popup ⇄ page panel)
            // shows as RUNNING here too.
            else if (!UI.running && p.step) setRunning(true);
            break;

        // v17: the engine's 10-second "still alive" beat keeps both consoles in sync.
        case 'heartbeat':
            if (!UI.running) setRunning(true);
            break;

        case 'turnstile':
            $('tsState').textContent = t('token') + ' ' + String(p.token || '').slice(0, 14) + '…';
            $('tsState').className = 'good';
            if ($('alertBar').dataset.code === 'turnstile') $('alertBar').classList.remove('show');
            break;

        case 'awaitingOtp':
            UI.awaitingOtp = true;
            clearOtpBoxes();                      // never show a previous code in the boxes
            enableOtp(true);
            $('otpHint').textContent = t('otpHintAsk', { phone: p.phone || '—' });
            $('otpHint').classList.add('live');
            if (OTP.relay && OTP.pairCode) setOtpRelay('waiting', t('relayWaiting'));
            otpFocus(0);
            break;

        // Relay status pushed up by background.js while it polls the phone relay.
        case 'otpRelay':
            setOtpRelay(p.state, p.msg);
            break;

        // background.js received an OTP from the phone and submitted it for us.
        case 'otpAutoFilled':
            // v15: the code is NOT shown — boxes stay blank so it can never be
            // confused with (or mixed into) the next OTP.
            UI.awaitingOtp = false;
            clearOtpBoxes();
            enableOtp(false);
            UI.otpHintKey = 'otpHintAuto';
            $('otpHint').textContent = t('otpHintAuto');
            $('otpHint').classList.remove('live');
            setOtpRelay('done', t('relayDone'));
            logLine('OK', 'OTP auto-filled from the paired phone');
            break;

        case 'dates':
            setDates(p.dates);
            if (p.cycle) { UI.cycle = p.cycle; $('stCycle').textContent = p.cycle; }
            break;

        case 'attempt':
            scheduleRtSave();
            UI.attempts = p.attempt || UI.attempts + 1;
            $('stAttempts').textContent = UI.attempts;
            if (p.cycle) $('stCycle').textContent = p.cycle;
            $('rrDate').textContent = p.date + (p.total ? '  (' + p.index + '/' + p.total + ')' : '');
            clearInterval(UI.countdown);
            $('stNext').textContent = '···';
            break;

        case 'tick':
            startCountdown(p.waitMs || 20000);
            setPace(p.reason, p.waitMs);
            break;

        case 'config':
            if (p.dates) setDates(p.dates);
            break;

        case 'status':
            if (p && p.fileUploadStatus) logLine('INFO', 'Status: ' + p.fileUploadStatus);
            break;

        case 'upload':
            if (p.error) logLine('ERR', 'Webfile rejected: ' + p.error);
            else logLine('OK', 'Webfile: ' + (p.fullName || '?') +
                               (p.primary ? ' — primary applicant' : ' — additional applicant'));
            break;

        case 'slotResult':
            if (p.rateLimited) logLine('WARN', 'Rate limited — backing off');
            else if (p.full) logLine('INFO', 'Slot FULL for ' + (p.appointmentDate || '?'));
            break;

        case 'reserved':
            scheduleRtSave();
            setRunning(false);
            setPaused(false);
            $('wonCard').classList.add('show');
            $('hero').classList.add('won');
            $('runPill').className = 'runpill done'; $('runPill').textContent = t('done');
            $('wonText').textContent = t('wonText', { date: p.appointmentDate || '' }) +
                                       (p.ttl ? t('wonPay', { m: Math.round(p.ttl / 60) }) : '');
            logLine('OK', 'RESERVED ' + (p.appointmentDate || ''));
            break;

        case 'payment':
            scheduleRtSave();
            $('payUrl').value = p.webview_url || '';
            $('payOpen').disabled = !p.webview_url;
            $('payCard').classList.add('live');
            logLine('OK', 'Payment gateway captured');
            break;

        // v17: background recorded the link (from the API answer or the gateway tab)
        // and tried to copy it to the clipboard by itself.
        case 'paymentLink':
            if (!p.url) break;
            $('payUrl').value = p.url;
            $('payOpen').disabled = false;
            $('payCard').classList.add('live');
            scheduleRtSave();
            if (p.copied) {
                flashPayCopied();
                logLine('OK', t('payAuto'));
            } else {
                // The offscreen copy failed — try from here (works when this window has focus).
                copyPayLink(true);
            }
            break;

        case 'error':
            setRunning(false);
            setPaused(false);
            logLine('ERR', p.message || 'unknown error');
            if (p.message) setRawStageMsg(p.message); else setStageMsgKey('stoppedErr');
            refreshCheckpoint();
            break;
    }
});

// ------------------------------------------------------------------
//  OTP boxes
// ------------------------------------------------------------------
function otpInputs() { return qsa('#otpBoxes .otp'); }
function otpValue() { return otpInputs().map(i => i.value).join(''); }
function otpFocus(i) { const b = otpInputs()[i]; if (b) b.focus(); }
function enableOtp(on) {
    otpInputs().forEach(i => { i.disabled = !on; });
    $('otpSend').disabled = !on;
    $('otpBoxes').classList.toggle('live', !!on);
}
function clearOtpBoxes() { otpInputs().forEach(i => { i.value = ''; }); }

// Relay status pill under the OTP row.
function setOtpRelay(state, msg) {
    const el = $('otpRelayState');
    if (!el) return;
    if (!state || state === 'off') { el.className = 'otp-relay'; el.textContent = ''; return; }
    el.className = 'otp-relay show ' + state;
    el.textContent = msg || '';
}

function wireOtp() {
    const boxes = otpInputs();
    boxes.forEach((box, i) => {
        box.addEventListener('input', () => {
            box.value = box.value.replace(/\D/g, '').slice(0, 1);
            if (box.value && i < 5) otpFocus(i + 1);
            if (otpValue().length === 6) sendOtp();
        });
        box.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace' && !box.value && i > 0) otpFocus(i - 1);
            if (e.key === 'ArrowLeft' && i > 0) otpFocus(i - 1);
            if (e.key === 'ArrowRight' && i < 5) otpFocus(i + 1);
        });
        box.addEventListener('paste', (e) => {
            const txt = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
            if (!txt) return;
            e.preventDefault();
            txt.split('').forEach((c, k) => { if (boxes[k]) boxes[k].value = c; });
            otpFocus(Math.min(txt.length, 5));
            if (txt.length === 6) sendOtp();
        });
    });
    enableOtp(false);
}

async function sendOtp() {
    const code = otpValue();
    if (!/^\d{6}$/.test(code)) { logLine('WARN', 'Enter all 6 digits'); return; }
    $('otpSend').disabled = true;
    // A manual submit wins over the relay — tell background to stop polling.
    call('otp_relay_stop');
    setOtpRelay('off');
    const r = await page('submitOtp', { code }, 120000);
    if (r.ok && r.data && r.data.ok) {
        logLine('OK', 'OTP submitted');
        UI.awaitingOtp = false;
        UI.otpHintKey = 'otpHintSent';
        $('otpHint').textContent = t('otpHintSent');
        $('otpHint').classList.remove('live');
        enableOtp(false);
        otpInputs().forEach(i => { i.value = ''; });
    } else {
        logLine('ERR', 'OTP: ' + ((r.data && r.data.error) || r.error || 'rejected'));
        $('otpSend').disabled = false;
    }
}

// ------------------------------------------------------------------
//  profiles — the multi-person store
// ------------------------------------------------------------------
function newId() {
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function blankSet(name) {
    return {
        name: name || 'New person',
        cfg: { phone: '', password: '', mission: '', center: '', prefDates: '',
               rrDelay: DEFAULT_NUMS.rrDelay, rlDelay: DEFAULT_NUMS.rlDelay, scanMonths: DEFAULT_NUMS.scanMonths,
               minGap: DEFAULT_NUMS.minGap, cdCount: DEFAULT_NUMS.cdCount, cdMin: DEFAULT_NUMS.cdMin },
        toggles: { tSignin: true, tOtp: true, tDismiss: true, tNav: true,
                   tUpload: true, tMission: true, tSlot: true, tApi: false },
        files: []
    };
}

function activeSet() {
    if (!PROFILES) return null;
    return PROFILES.sets[PROFILES.active] || null;
}

// ------------------------------------------------------------------
//  v15.4: everything on screen belongs to ONE person. Each profile keeps its
//  own run results (attempts, dates, payment link, reserved card, upload
//  status, recent messages). Switching saves the old person's and shows the
//  new person's — nothing of Person 1 is ever shown for Person 2.
// ------------------------------------------------------------------
function blankRt() { return { attempts: 0, cycle: 0, dates: [], rrDate: '', payUrl: '', won: '', up: null, logs: [] }; }
function captureRuntime(set) {
    const s = set || activeSet();
    if (!s) return;
    s.rt = {
        attempts: UI.attempts || 0, cycle: UI.cycle || 0, dates: (UI.dates || []).slice(0, 40),
        rrDate: $('rrDate').textContent === '—' ? '' : $('rrDate').textContent,
        payUrl: $('payUrl').value || '',
        won: $('wonCard').classList.contains('show') ? $('wonText').textContent : '',
        up: UI.up || null,
        logs: UI.logs.slice(-60)
    };
}
function paintRuntime(set) {
    const rt = Object.assign(blankRt(), (set && set.rt) || {});
    UI.attempts = rt.attempts; UI.cycle = rt.cycle;
    $('stAttempts').textContent = rt.attempts; $('stCycle').textContent = rt.cycle;
    setDates(rt.dates);
    $('rrDate').textContent = rt.rrDate || '—';
    clearInterval(UI.countdown); $('stNext').textContent = '—';
    $('paceState').textContent = '—'; $('paceState').className = 'muted';
    $('payUrl').value = rt.payUrl; $('payOpen').disabled = !rt.payUrl;
    $('payCard').classList.toggle('live', !!rt.payUrl);
    $('wonCard').classList.toggle('show', !!rt.won); $('wonText').textContent = rt.won || '';
    $('hero').classList.toggle('won', !!rt.won);
    if (!UI.running) {
        $('runPill').className = 'runpill' + (rt.won ? ' done' : '');
        $('runPill').textContent = rt.won ? t('done') : t('idle');
    }
    UI.up = rt.up; UI.upBusy = {};
    UI.logs = (rt.logs || []).slice();
    renderLog();
    // Clear anything personal that was on screen for the previous person.
    $('alertBar').classList.remove('show');
    $('fileWarn') && $('fileWarn').classList.remove('show');
    clearOtpBoxes(); enableOtp(false); UI.awaitingOtp = false;
    UI.otpHintKey = 'otpHintIdle'; $('otpHint').textContent = t('otpHintIdle'); $('otpHint').classList.remove('live');
    setOtpRelay('off');
    if ($('mOtpCode')) $('mOtpCode').value = '';
    renderUploads();
}
let rtSaveTimer = null;
function scheduleRtSave() {
    clearTimeout(rtSaveTimer);
    rtSaveTimer = setTimeout(() => { captureRuntime(); persistProfiles(); }, 1500);
}

// Read everything currently on screen back into the active profile.
function captureUIToActiveSet() {
    const s = activeSet();
    if (!s) return;
    s.cfg = {};
    CFG_KEYS.forEach(k => { s.cfg[k] = MS_KEYS.includes(k) ? uiToMs($(k).value) : $(k).value; });
    s.toggles = {};
    TOGGLES.forEach(k => { s.toggles[k] = $(k).checked; });
    s.files = UI.files;
}

// Paint a profile's stored values onto the screen.
function paintSetToUI(s) {
    CFG_KEYS.forEach(k => {
        let v = (s.cfg && s.cfg[k] != null && s.cfg[k] !== '') ? s.cfg[k] : (DEFAULT_NUMS[k] || '');
        if (MS_KEYS.includes(k)) v = msToUi(v) || msToUi(DEFAULT_NUMS[k]);
        $(k).value = v;
    });
    TOGGLES.forEach(k => {
        const v = (s.toggles && s.toggles[k] != null) ? !!s.toggles[k] : (k !== 'tApi');
        $(k).checked = v;
    });
    UI.files = Array.isArray(s.files) ? s.files.filter(f => f && f.b64 && f.name) : [];
    if (UI.files.length > 4) {
        const extra = UI.files.splice(4).map(f => f.name);
        s.files = UI.files;
        setTimeout(() => { persistProfiles(); showFileWarn(extra); }, 0);
    }
    renderFiles();
}

let lastProfilesJson = '';
function persistProfiles() {
    lastProfilesJson = JSON.stringify(PROFILES);
    chrome.storage.local.set({ [PROFILES_KEY]: PROFILES }, () => {
        if (chrome.runtime.lastError) logLine('WARN', 'Could not save profiles: ' + chrome.runtime.lastError.message);
    });
}

function renderProfileBar() {
    if ($('filesFor') && activeSet()) $('filesFor').textContent = activeSet().name;   // v19: whose files the SETTINGS list shows
    const bar = $('profChips');
    if (!bar || !PROFILES) return;
    bar.innerHTML = PROFILES.order.map(id => {
        const s = PROFILES.sets[id];
        if (!s) return '';
        const active = id === PROFILES.active;
        return '<button class="pchip' + (active ? ' active' : '') + '" data-id="' + id + '" title="Switch to ' +
               esc(s.name) + '">' + esc(s.name) + '</button>';
    }).join('');
    bar.querySelectorAll('.pchip').forEach(b =>
        b.addEventListener('click', () => switchProfile(b.dataset.id)));
    $('profName').textContent = (activeSet() && activeSet().name) || '—';
    $('profDelete').disabled = PROFILES.order.length <= 1;
}

// Switch profiles: save the current screen, then load the target and re-push its
// PDF queue to the driver so START/upload use the right person's files.
async function switchProfile(id) {
    if (!PROFILES || id === PROFILES.active || !PROFILES.sets[id]) return;
    if (UI.running) {
        showAlert({ code: 'paused', level: 'warn', title: '⏸ ' + t('switchBlocked'), message: '' });
        showTab('run');
        return;
    }
    captureUIToActiveSet();
    captureRuntime();                       // keep Person 1's results with Person 1
    PROFILES.active = id;
    paintSetToUI(PROFILES.sets[id]);
    paintRuntime(PROFILES.sets[id]);        // and show only Person 2's
    persistProfiles();
    renderProfileBar();
    pushOtpContext();
    setStageMsgKey('switched', { name: PROFILES.sets[id].name });
    await syncFiles(true);
}

async function addProfile() {
    if (!PROFILES) return;
    if (UI.running) { showAlert({ code: 'paused', level: 'warn', title: '⏸ ' + t('switchBlocked'), message: '' }); return; }
    captureUIToActiveSet();
    captureRuntime();
    const suggested = 'Person ' + (PROFILES.order.length + 1);
    const asked = await uiPrompt(t('qAddName'), suggested);
    if (asked === null) return;                              // cancelled
    const name = asked.trim() || suggested;
    const id = newId();
    PROFILES.sets[id] = blankSet(name);
    PROFILES.order.push(id);
    PROFILES.active = id;
    paintSetToUI(PROFILES.sets[id]);
    paintRuntime(PROFILES.sets[id]);
    persistProfiles();
    renderProfileBar();
    pushOtpContext();
    logLine('OK', 'Added profile ' + name);
    await syncFiles(true);
}

async function renameProfile() {
    const s = activeSet();
    if (!s) return;
    const name = ((await uiPrompt(t('qRename'), s.name)) || '').trim();
    if (!name) return;
    s.name = name;
    persistProfiles();
    renderProfileBar();
    logLine('INFO', 'Renamed profile to ' + name);
}

async function deleteProfile() {
    if (!PROFILES || PROFILES.order.length <= 1) return;
    if (UI.running) { showAlert({ code: 'paused', level: 'warn', title: '⏸ ' + t('switchBlocked'), message: '' }); return; }
    const s = activeSet();
    if (!await uiConfirm(t('qDelete', { name: s ? s.name : '' }), t('dlgDelete'), true)) return;
    const gone = PROFILES.active;
    PROFILES.order = PROFILES.order.filter(x => x !== gone);
    delete PROFILES.sets[gone];
    PROFILES.active = PROFILES.order[0];
    persistProfiles();
    paintSetToUI(PROFILES.sets[PROFILES.active]);
    paintRuntime(PROFILES.sets[PROFILES.active]);
    renderProfileBar();
    pushOtpContext();
    logLine('INFO', 'Deleted a profile');
    await syncFiles(true);
}

// ------------------------------------------------------------------
//  config persistence (profile-scoped)
// ------------------------------------------------------------------
// Called on every field change: fold the screen into the active profile and save.
function saveCfg() {
    captureUIToActiveSet();
    persistProfiles();
    pushOtpContext();   // keep background's copy of the active phone fresh
}

// Load the whole store (migrating the old single-config layout on first run),
// then paint the active profile.
async function loadProfiles() {
    const s = await chrome.storage.local.get([PROFILES_KEY, OTP_KEY, LEGACY_CFG, LEGACY_FILES, 'lastPaymentUrl']);

    if (s[PROFILES_KEY] && s[PROFILES_KEY].sets && Object.keys(s[PROFILES_KEY].sets).length) {
        PROFILES = s[PROFILES_KEY];
        if (!PROFILES.order || !PROFILES.order.length) PROFILES.order = Object.keys(PROFILES.sets);
        if (!PROFILES.sets[PROFILES.active]) PROFILES.active = PROFILES.order[0];
    } else {
        // First run under the new layout — seed Person 1 from any legacy config/queue.
        const id = newId();
        const set = blankSet('Person 1');
        const c = s[LEGACY_CFG] || {};
        CFG_KEYS.forEach(k => { if (c[k] != null && c[k] !== '') set.cfg[k] = c[k]; });
        TOGGLES.forEach(k => { if (c[k] != null) set.toggles[k] = !!c[k]; });
        if (Array.isArray(s[LEGACY_FILES])) set.files = s[LEGACY_FILES].filter(f => f && f.b64 && f.name);
        PROFILES = { active: id, order: [id], sets: { [id]: set } };
        persistProfiles();
    }

    // OTP relay config (device-wide). Disabled by default so no phone/ID leaves this PC.
    OTP = Object.assign({ pairCode: '', relay: false }, s[OTP_KEY] || {});
    if (!OTP.pairCode) { OTP.pairCode = mintPairCode(); chrome.storage.local.set({ [OTP_KEY]: OTP }); }

    paintSetToUI(PROFILES.sets[PROFILES.active]);
    paintRuntime(PROFILES.sets[PROFILES.active]);
    renderProfileBar();
    lastProfilesJson = JSON.stringify(PROFILES);
}

// The toolbar popup and the in-page panel are two separate windows on the same
// store. Without this, whichever saved last silently overwrote the other's
// profiles — that is how a person's details could "disappear".
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[PROFILES_KEY] || !PROFILES) return;
    const nv = changes[PROFILES_KEY].newValue;
    if (!nv || !nv.sets) return;
    const j = JSON.stringify(nv);
    if (j === lastProfilesJson) return;             // our own write
    lastProfilesJson = j;
    const prevActive = PROFILES.active;
    PROFILES = nv;
    if (!PROFILES.order || !PROFILES.order.length) PROFILES.order = Object.keys(PROFILES.sets);
    if (!PROFILES.sets[PROFILES.active]) PROFILES.active = PROFILES.order[0];
    const focused = document.activeElement && CFG_KEYS.includes(document.activeElement.id);
    if (!focused) paintSetToUI(activeSet());       // don't yank a field you're typing in
    if (prevActive !== PROFILES.active) paintRuntime(activeSet());
    renderProfileBar();
    pushOtpContext();
});

// Auto-verify mission + IVAC centre against the canonical lists (plus any live
// centres loaded from the session). When confident, rewrite the field to the
// official spelling; otherwise warn. Returns true when both are known/blank.
// `announce` controls whether an all-good result is logged (quiet on keystroke).
function verifyMissionCentre(announce) {
    let ok = true;

    const mRaw = $('mission').value.trim();
    if (mRaw) {
        const m = resolveName(mRaw, MISSIONS);
        if (m) {
            if (m !== mRaw) { $('mission').value = m; logLine('INFO', 'Mission corrected to "' + m + '"'); saveCfg(); }
            else if (announce) logLine('OK', 'Mission "' + m + '" verified');
        } else {
            ok = false;
            logLine('WARN', 'Mission "' + mRaw + '" is not a known IVAC mission (' + MISSIONS.join(', ') + ')');
        }
    }

    const cRaw = $('center').value.trim();
    if (cRaw) {
        const pool = CENTRES.concat(LIVE_CENTRES);
        const c = resolveName(cRaw, pool);
        if (c) {
            if (c !== cRaw) { $('center').value = c; logLine('INFO', 'IVAC centre corrected to "' + c + '"'); saveCfg(); }
            else if (announce) logLine('OK', 'IVAC centre "' + c + '" verified');
        } else {
            ok = false;
            logLine('WARN', 'IVAC centre "' + cRaw + '" not recognised — use LOAD CENTERS or pick from the list');
        }
    }
    return ok;
}

// Fill the mission + centre datalists with the canonical names so the user picks
// valid values instead of typing free-form.
function seedMissionCentreLists() {
    const md = $('missions');
    if (md) md.innerHTML = MISSIONS.map(m => '<option>' + esc(m) + '</option>').join('');
    const cd = $('centers');
    if (cd && !LIVE_CENTRES.length) cd.innerHTML = CENTRES.map(c => '<option>' + esc(c) + '</option>').join('');
}

function buildCfg() {
    const pref = $('prefDates').value.split(',').map(s => s.trim()).filter(Boolean);
    return {
        phone: $('phone').value.trim(),
        password: $('password').value,
        mission: $('mission').value.trim(),
        ivacCenter: $('center').value.trim(),
        preferredDates: pref,
        scanMonths: parseInt($('scanMonths').value, 10) || 2,
        files: UI.files.slice(0, MAX_FILES),
        profileName: (activeSet() && activeSet().name) || null,
        // files this person's panel saw the site accept — so START never re-sends them
        knownSent: upRowsModel().filter(r => r.status === 'done').map(r => r.name),
        settings: {
            roundRobinDelay: fieldMs('rrDelay', 20000),
            rateLimitDelay: fieldMs('rlDelay', 25000),
            minGap: Math.max(5000, fieldMs('minGap', 8000)),
            cooldownAfter429: Math.max(2, parseInt($('cdCount').value, 10) || 4),
            cooldownMs: Math.max(1, parseInt($('cdMin').value, 10) || 3) * 60000
        },
        toggles: {
            signin: $('tSignin').checked,
            otp: $('tOtp').checked,
            dismiss: $('tDismiss').checked,
            nav: $('tNav').checked,
            upload: $('tUpload').checked,
            mission: $('tMission').checked,
            slot: $('tSlot').checked
        }
    };
}

// ------------------------------------------------------------------
//  OTP phone relay — pairing + settings
// ------------------------------------------------------------------
function mintPairCode() {
    // Human-friendly, no ambiguous chars. Unique per install (~40 bits), so two
    // clients never share a routing key. Shared once with the phone app.
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    const r = crypto.getRandomValues(new Uint8Array(8));
    for (let i = 0; i < 8; i++) s += A[r[i] % A.length];
    return s.slice(0, 4) + '-' + s.slice(4);
}

// Give background.js the current active phone + pair code so its relay poll can
// route. Called whenever the phone, pair code, or active profile changes.
function pushOtpContext() {
    const phone = $('phone').value.trim();
    call('otp_relay_config', { phone, pairCode: OTP.pairCode, relay: !!OTP.relay });
}

function renderOtpPanel() {
    if ($('otpPair')) $('otpPair').textContent = OTP.pairCode || '—';
    if ($('otpRelayToggle')) $('otpRelayToggle').checked = !!OTP.relay;
}

// ------------------------------------------------------------------
//  PDF queue → base64 (an extension can't read your disk directly, so the
//  bytes travel through the popup into the page's own file input)
//
//  The queue is ADDITIVE and ordered: slot 0 is the primary applicant, everything
//  after it is an additional applicant. Two separate pickers, because a single
//  multi-select picker replaced the whole queue every time you used it — there was
//  no way to add a second applicant after choosing the first.
//
//  The queue now lives INSIDE the active profile, so each person keeps their own
//  PDFs across a reload.
// ------------------------------------------------------------------
function readAsB64(file) {
    return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result).split(',')[1]);
        fr.onerror = () => reject(new Error('Could not read ' + file.name));
        fr.readAsDataURL(file);
    });
}

async function toEntry(f) {
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) {
        logLine('WARN', f.name + ' is not a PDF — skipped');
        return null;
    }
    if (f.size > 500 * 1024) logLine('WARN', f.name + ' is over 500KB — the site will reject it');
    else logLine('OK', t('fAdded', { name: f.name }));
    return { name: f.name, mime: f.type || 'application/pdf', b64: await readAsB64(f), primary: false };
}

// Persist the active profile (which now holds the queue) so it survives a reload.
function persistFiles() {
    captureUIToActiveSet();
    persistProfiles();
}

// Push the queue down to the driver after every change so START never runs against
// a stale list.
async function syncFiles(quiet) {
    UI.files.forEach((f, i) => { f.primary = (i === 0); });
    persistFiles();
    renderFiles();
    const r = await page('setFiles', { files: UI.files.slice(0, MAX_FILES) });
    if (!quiet) {
        logLine(r.ok ? 'OK' : 'ERR',
                r.ok ? UI.files.length + ' PDF(s) queued — ' +
                       (UI.files.length ? UI.files[0].name + ' is the primary applicant' : 'queue cleared')
                     : 'Queue failed: ' + r.error);
    }
}

// Picker 1 — the primary applicant. Always takes slot 0, replacing whatever was
// there, and never disturbs the additional applicants behind it.
async function onPickPrimary(e) {
    const f = (e.target.files || [])[0];
    e.target.value = '';
    if (!f) return;
    const entry = await toEntry(f);
    if (!entry) return;
    const rest = UI.files.slice(1);
    UI.files = [entry, ...rest];
    await syncFiles();
}

// Picker 2 — additional applicants. Appends, so you can add them one at a time or
// several at once, in as many trips as you like.
// Red notice right under the queue when someone tries to add a 5th+ file.
let fileWarnTimer = null;
function showFileWarn(names) {
    const el = $('fileWarn');
    if (!el || !names.length) return;
    el.innerHTML = '<b>' + esc(t('fileWarnTitle')) + '</b>' +
                   '<span class="names">' + esc(t('fileWarnNames', { names: names.join(', ') })) + '</span>';
    el.classList.add('show');
    try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
    beep('err');
    logLine('WARN', t('fileWarnTitle') + ' ' + t('fileWarnNames', { names: names.join(', ') }));
    clearTimeout(fileWarnTimer);
    fileWarnTimer = setTimeout(() => el.classList.remove('show'), 12000);
}

async function onPickOthers(e) {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    const rejected = [];
    for (const f of files) {
        if (UI.files.length >= MAX_FILES) {
            rejected.push(f.name);
            continue;
        }
        if (UI.files.some(x => x.name === f.name)) {
            logLine('WARN', f.name + ' is already queued — skipped');
            continue;
        }
        const entry = await toEntry(f);
        if (entry) UI.files.push(entry);
    }
    if (rejected.length) showFileWarn(rejected);
    if (!UI.files.length) return;
    await syncFiles();
}

function removeFile(i) {
    $('fileWarn').classList.remove('show');
    const gone = UI.files.splice(i, 1)[0];
    if (gone) logLine('INFO', 'Removed ' + gone.name + ' from the queue');
    syncFiles(true);
}

// ------------------------------------------------------------------
//  v15.3: WEBFILES card — live status + emergency ⬆ per file
// ------------------------------------------------------------------
const MAX_FILES = 4;
// Solid black "upload" arrow, drawn as SVG so it looks identical on every PC
// (the ⬆ character turns into a blue emoji box on Windows).
const UP_ARROW = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">' +
                 '<path d="M8 1.2 .6 8.4h4.6v5.8h5.6V8.4h4.6z" fill="currentColor"/></svg>';
function upRowsModel() {
    const live = UI.up && Array.isArray(UI.up.files) ? UI.up.files : null;
    return UI.files.slice(0, MAX_FILES).map((f, i) => {
        const l = live && live.find(x => x.name === f.name);
        let status = l ? l.status : 'pending';
        if (UI.upBusy[i]) status = 'uploading';
        return { name: f.name, slot: i, primary: i === 0, status, tries: l ? l.tries : 0 };
    });
}
function renderUpStrip(rows) {
    const chips = $('upChips');
    if (!chips) return;
    const done = rows.filter(r => r.status === 'done').length;
    $('upStripCount').textContent = done + ' / ' + rows.length;
    $('upStrip').classList.toggle('all', rows.length > 0 && done === rows.length);
    $('upStrip').classList.toggle('attn', rows.some(r => r.status === 'failed' || r.status === 'check'));
    const mark = { done: '✓', uploading: '⟳', failed: '✕', check: '!', pending: '' };
    chips.innerHTML = rows.length
        ? rows.map(r => '<span class="uchip ' + r.status + '" title="' + esc(r.name) + '">' + (r.slot + 1) +
                         (mark[r.status] ? ' ' + mark[r.status] : '') + '</span>').join('')
        : '<span class="uchip none">—</span>';
}

function renderUploads() {
    const box = $('upRows'), card = $('upCard');
    if (!box) return;
    const rows = upRowsModel();
    renderUpStrip(rows);
    const done = rows.filter(r => r.status === 'done').length;
    $('upCount').textContent = done + ' / ' + rows.length;
    const c = UI.up && UI.up.count;
    $('upSite').textContent = (c != null) ? t('upSite', { n: c }) : '';
    card.classList.toggle('all', rows.length > 0 && done === rows.length);
    card.classList.toggle('attn', rows.some(r => r.status === 'failed' || r.status === 'check'));
    if (!rows.length) { box.innerHTML = '<div class="up-empty">' + esc(t('upEmpty')) + '</div>'; return; }
    box.innerHTML = rows.map(r =>
        '<div class="uprow ' + r.status + (r.primary ? ' primary' : '') + '">' +
            '<span class="n">' + (r.slot + 1) + '</span>' +
            '<span class="fname" title="' + esc(r.name) + '">' + esc(r.name) + '</span>' +
            '<span class="role">' + (r.primary ? t('primary') : t('applicant', { n: r.slot + 1 })) + '</span>' +
            '<span class="upst">' + esc(t('ust.' + r.status)) + (r.status === 'failed' && r.tries ? ' ×' + r.tries : '') + '</span>' +
            '<button class="btn xs upbtn" data-slot="' + r.slot + '" title="' + esc(t('upBtn')) + '"' +
                (r.status === 'uploading' || r.status === 'done' ? ' disabled' : '') + '>' + UP_ARROW + '</button>' +
        '</div>').join('');
    box.querySelectorAll('.upbtn').forEach(b =>
        b.addEventListener('click', () => manualUpload(parseInt(b.dataset.slot, 10))));
}

// ------------------------------------------------------------------
//  v15.4: MANUAL tab — one step at a time
// ------------------------------------------------------------------
async function busyBtn(id, fn) {
    const b = $(id);
    if (!b || b.classList.contains('working')) return;
    b.classList.add('working'); if (b.tagName === 'BUTTON') b.disabled = true;
    try { await fn(); } finally { b.classList.remove('working'); if (b.tagName === 'BUTTON') b.disabled = false; }
}
function runBlocks() { return UI.running && !UI.paused; }

async function manualSignin() {
    if (runBlocks()) { logLine('WARN', t('mBusyRun')); return; }
    const cfg = buildCfg();
    if (!cfg.phone || !cfg.password) { logLine('WARN', t('mNoCreds')); showTab('run'); $('phone').focus(); return; }
    saveCfg();
    logLine('INFO', t('mWorking') + ' ' + t('mSignin'));
    const r = await page('domStep', { step: 'signin', cfg: { phone: cfg.phone, password: cfg.password } }, 70000);
    if (r.ok && r.data && r.data.done) logLine('OK', t('mSigninOk'));
    else logLine('ERR', t('mSignin') + ': ' + ((r.data && r.data.error) || r.error || 'failed'));
}

async function manualOtp() {
    const code = ($('mOtpCode').value || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(code)) { logLine('WARN', t('mOtp6')); $('mOtpCode').focus(); return; }
    call('otp_relay_stop');
    const r = await page('submitOtp', { code }, 120000);
    if (r.ok && r.data && r.data.ok) {
        $('mOtpCode').value = '';                       // never keep an old code around
        clearOtpBoxes();
        logLine('OK', t('mOtpOk'));
    } else logLine('ERR', 'OTP: ' + ((r.data && r.data.error) || r.error || 'rejected'));
}

async function manualUploadAll() {
    const n = Math.min(UI.files.length, MAX_FILES);
    if (!n) { logLine('WARN', t('mNoFiles')); return; }
    await page('setFiles', { files: UI.files.slice(0, MAX_FILES) });
    for (let i = 0; i < n; i++) {
        const row = upRowsModel()[i];
        if (row && row.status === 'done') continue;
        await manualUpload(i);
        const after = upRowsModel()[i];
        if (!after || after.status !== 'done') break;     // stop at the first file the site didn't take
    }
    const rows = upRowsModel();
    const d = rows.filter(r => r.status === 'done').length;
    logLine(d === rows.length ? 'OK' : 'WARN', d === rows.length ? t('mUpDone', { n: rows.length }) : t('mUpPart', { d, n: rows.length }));
}

async function manualSlot() {
    if (runBlocks()) { logLine('WARN', t('mBusyRun')); return; }
    const cfg = buildCfg(); delete cfg.files;
    const r = await page('manualSlot', { cfg }, 90000);
    const d = r.data || {};
    if (!r.ok) { logLine('ERR', t('mSlot') + ': ' + r.error); return; }
    if (d.reserved) logLine('OK', t('mSlotOk', { date: d.date }));
    else if (d.date) logLine(d.full ? 'INFO' : 'WARN', t('mSlotFail', { date: d.date, why: d.error, next: d.next || '—' }));
    else logLine('WARN', t('mSlot') + ': ' + (d.error || 'failed'));
}

async function manualUpload(slot) {
    const f = UI.files[slot];
    if (!f || UI.upBusy[slot]) return;
    UI.upBusy[slot] = true; renderUploads();
    logLine('INFO', '[manual] Uploading ' + f.name + '…');
    let r = await page('uploadFile', { name: f.name, slot }, 130000);
    // The page may have reloaded and lost the queue — re-push it once and retry.
    if (r.ok && r.data && r.data.notQueued) {
        await page('setFiles', { files: UI.files.slice(0, MAX_FILES) });
        r = await page('uploadFile', { name: f.name, slot }, 130000);
    }
    delete UI.upBusy[slot];
    if (r.ok && r.data && r.data.state) UI.up = r.data.state;
    renderUploads();
    if (!r.ok) { logLine('ERR', '[manual] ' + (r.error || 'failed')); return; }
    const d = r.data || {};
    if (d.ok) logLine('OK', '[manual] ' + f.name + (d.already ? ' was already on the site' : ' uploaded'));
    else if (d.needPrimary) { logLine('WARN', t('upNeedPrimary')); showAlert({ code: 'upload_failed', level: 'warn', title: '⬆ ' + t('upTitle'), message: t('upNeedPrimary') }); }
    else if (/upload page/i.test(d.error || '')) logLine('WARN', t('upNotPage'));
    else logLine('ERR', '[manual] ' + f.name + ': ' + (d.error || 'not accepted'));
}

// v19: four fixed rows — 1 primary + 3 other applicants. An empty row has + ADD,
// a filled row shows the file with REPLACE and ✕. All of it belongs to the active profile.
let replaceSlot = -1;
function fileKB(f) { return Math.round((f && f.b64 ? f.b64.length * 3 / 4 : 0) / 1024); }
function renderFiles() {
    const box = $('fileList');
    const info = $('queueInfo');
    renderUploads();
    const s = activeSet();
    if ($('filesFor')) $('filesFor').textContent = s ? s.name : '';
    let html = '';
    for (let i = 0; i < MAX_FILES; i++) {
        const f = UI.files[i];
        const label = i === 0 ? t('slotPrimary') : t('slotOther', { n: i + 1 });
        if (f) {
            const kb = fileKB(f), big = kb > 500;
            html += '<div class="slot has' + (i === 0 ? ' p' : '') + (big ? ' big' : '') + '">' +
                '<span class="n">' + (i + 1) + '</span>' +
                '<span class="sl-t"><b>' + esc(label) + '</b><span class="fname" title="' + esc(f.name) + '">' + esc(f.name) + '</span>' +
                '<small>' + kb + ' KB' + (big ? ' · ' + esc(t('fBig')) : '') + '</small></span>' +
                '<button class="btn xs sl-rep" data-i="' + i + '">' + esc(t('fReplace')) + '</button>' +
                '<button class="kill" data-i="' + i + '" title="' + esc(t('fRemove')) + '">✕</button>' +
            '</div>';
        } else {
            const next = i === UI.files.length;          // only the first empty row is active
            html += '<div class="slot empty' + (next ? '' : ' wait') + '">' +
                '<span class="n">' + (i + 1) + '</span>' +
                '<span class="sl-t"><b>' + esc(label) + '</b><small>' + esc(t('fEmpty')) + '</small></span>' +
                (next ? '<button class="btn xs go sl-add" data-i="' + i + '">' + esc(t('fAdd')) + '</button>' : '') +
            '</div>';
        }
    }
    box.className = 'files slots';
    box.innerHTML = html;
    box.querySelectorAll('.kill').forEach(b =>
        b.addEventListener('click', () => removeFile(parseInt(b.dataset.i, 10))));
    box.querySelectorAll('.sl-add').forEach(b => b.addEventListener('click', () => {
        if (parseInt(b.dataset.i, 10) === 0) $('pdfPrimary').click(); else $('pdfOthers').click();
    }));
    box.querySelectorAll('.sl-rep').forEach(b => b.addEventListener('click', () => {
        const i = parseInt(b.dataset.i, 10);
        if (i === 0) { $('pdfPrimary').click(); return; }
        replaceSlot = i; $('pdfReplace').click();
    }));
    info.textContent = UI.files.length ? t('queueInfo', { n: UI.files.length }) : t('queueEmpty');
}

// REPLACE on rows 2–4: swap that one file, keep its place in the queue.
async function onPickReplace(e) {
    const f = (e.target.files || [])[0];
    e.target.value = '';
    const i = replaceSlot; replaceSlot = -1;
    if (!f || i < 1 || i >= UI.files.length) return;
    if (UI.files.some((x, j) => j !== i && x.name === f.name)) { logLine('WARN', f.name + ' is already queued — skipped'); return; }
    const entry = await toEntry(f);
    if (!entry) return;
    UI.files[i] = entry;
    await syncFiles();
}
// ------------------------------------------------------------------
//  run control
// ------------------------------------------------------------------
function setRunning(on) {
    UI.running = !!on;
    const b = $('startBtn');
    b.classList.toggle('running', UI.running);
    b.textContent = UI.running ? t('runningBtn') : t('start');
    b.disabled = UI.running;
    $('stopBtn').disabled = !UI.running;
    $('pauseBtn').disabled = !UI.running;
    if (!UI.running) { clearInterval(UI.countdown); if (UI.paused) setPaused(false); }
    const pill = $('runPill');
    if (!pill.classList.contains('done') || UI.running) {
        pill.className = 'runpill' + (UI.running ? (UI.paused ? ' pause' : ' run') : '');
        pill.textContent = UI.running ? (UI.paused ? t('paused') : t('running')) : t('idle');
    }
    if (UI.running) $('hero').classList.remove('won');
}

// ------------------------------------------------------------------
//  v15: PAUSE / RESUME
// ------------------------------------------------------------------
function setPaused(on, reason, until, quiet) {
    UI.paused = !!on;
    UI.pauseReason = on ? (reason || 'manual') : '';
    UI.pauseUntil = on ? (until || 0) : 0;
    clearInterval(UI.pauseTimer);
    const pb = $('pauseBtn');
    pb.classList.toggle('resume', UI.paused);
    pb.textContent = UI.paused ? t('resume') : t('pause');
    pb.disabled = !UI.running && !UI.paused;
    $('hero').classList.toggle('paused', UI.paused);
    if (UI.running) {
        $('runPill').className = 'runpill ' + (UI.paused ? 'pause' : 'run');
        $('runPill').textContent = UI.paused ? t('paused') : t('running');
    }
    if (quiet) return;
    if (UI.paused) {
        clearInterval(UI.countdown);
        if (UI.pauseReason === 'upload') {
            setStageMsgKey('upPausedMsg');
        } else if (UI.pauseReason === 'signin') {
            setStageMsgKey('signinPausedMsg');
        } else if ((UI.pauseReason === 'cooldown' || UI.pauseReason === 'watchdog_limit') && UI.pauseUntil) {
            setStageMsgKey(UI.pauseReason === 'cooldown' ? 'coolMsg' : 'restMsg');
            const tick = () => {
                const left = Math.max(0, Math.ceil((UI.pauseUntil - Date.now()) / 1000));
                $('stNext').textContent = left + 's';
                $('paceState').textContent = t('paceCool', { s: left });
                $('paceState').className = 'warn';
                if (!left) clearInterval(UI.pauseTimer);
            };
            tick(); UI.pauseTimer = setInterval(tick, 1000);
        } else {
            setStageMsgKey('pausedMsg');
        }
    } else if (UI.running && UI.stage) {
        setStage(UI.stage);
    }
}

async function togglePause() {
    const btn = $('pauseBtn');
    btn.disabled = true;
    if (UI.paused) {
        // Push any edits made while paused (credentials, gaps, preferred dates).
        const cfg = buildCfg(); delete cfg.files;
        saveCfg();
        const r = await page('resumeFlow', { cfg }, 15000);
        if (r.ok) { setPaused(false); logLine('OK', 'Resumed'); }
        else logLine('ERR', 'Resume: ' + r.error);
    } else {
        const r = await page('pauseFlow', { reason: 'manual' }, 15000);
        if (r.ok && r.data && r.data.ok) { setPaused(true, 'manual'); logLine('INFO', 'Paused'); }
        else logLine('WARN', (r.data && r.data.error) || r.error || 'Nothing to pause');
    }
    btn.disabled = !UI.running && !UI.paused;
}

// Pace readout under the stats — what the polite scheduler decided.
function setPace(reason, ms) {
    const sec = Math.round((ms || 0) / 1000);
    const key = reason === '429' ? 'pace429' : reason === 'error' ? 'paceErr' :
                reason === 'empty' ? 'paceEmpty' : 'paceNormal';
    $('paceState').textContent = t(key, { s: sec });
    $('paceState').className = (reason === '429' || reason === 'error') ? 'warn' : 'good';
}

// ------------------------------------------------------------------
//  v15: CHECKPOINT card (resume a run that ended / a reloaded tab)
// ------------------------------------------------------------------
async function refreshCheckpoint() {
    const r = await call('checkpoint_get');
    UI.checkpoint = (r && r.success) ? r.result : null;
    renderCheckpoint();
}
// v15.4: no "Saved checkpoint" card. START always detects the page you are on
// and works from there; after a reload the run still resumes by itself.
function renderCheckpoint() {}

// ------------------------------------------------------------------
//  v15: ALERT banner + sound
// ------------------------------------------------------------------
const ALERT_ICON = { signin_failed: '🔑', otp: '📲', otp_auto: '✅', reserved: '✅', payment: '💳', cooldown: '⏸', turnstile: '🧩',
                     session: '🔐', credentials: '🔑', paused: '⏸', resumed_ckpt: '⟲', watchdog: '🛡',
                     watchdog_tab: '🛡', watchdog_stuck: '🛡', watchdog_limit: '⚠️', error: '⚠️',
                     upload_failed: '⬆', upload_nobox: '⬆', upload_mismatch: '⚠️', upload_stopped: '⛔' };
function showAlert(p) {
    const bar = $('alertBar');
    bar.className = 'alertbar show ' + (p.level || 'warn');
    bar.dataset.code = p.code || '';
    $('alertIcon').textContent = ALERT_ICON[p.code] || '🔔';
    $('alertTitle').textContent = String(p.title || '').replace(/^\S+\s/, '');
    $('alertMsg').textContent = p.message || '';
    // v17: only a human-held stop marks the console as paused. Upload / turnstile /
    // watchdog problems keep retrying by themselves (the engine's own 'paused'
    // event drives the button when it really pauses).
    if (p.code === 'credentials' || p.code === 'signin_failed') setPaused(true, p.code === 'signin_failed' ? 'signin' : p.code);
    logLine(p.level === 'err' ? 'ERR' : 'INFO', '[alert] ' + (p.title || '') + ' — ' + (p.message || ''));
}
// Fallback player (normally background.js plays sounds via offscreen.html).
function playFallback(sound, times, volume) {
    if (!UI.sound) return;
    try {
        AC = AC || new (window.AudioContext || window.webkitAudioContext)();
        const vol = Math.max(0.05, Math.min(1, volume == null ? 0.9 : volume)) * 0.35;
        if (sound === 'siren') {
            // v18.1: the same loud alarm bell offscreen.js plays (slot ×1, payment ×3).
            const pcm = alarmBellPcm(Math.max(1, Math.min(5, times || 1)), AC.sampleRate);
            const buf = AC.createBuffer(1, pcm.length, AC.sampleRate);
            buf.getChannelData(0).set(pcm);
            const src = AC.createBufferSource(), g = AC.createGain();
            src.buffer = buf; g.gain.value = Math.max(0.05, Math.min(1, volume == null ? 0.9 : volume)) * 0.97;
            src.connect(g); g.connect(AC.destination); src.start();
            return;
        }
        beep(sound === 'otp' || sound === 'success' ? 'ok' : 'warn');
    } catch (_) {}
}

// v18.1: loud electric alarm bell — a copy of offscreen.js alarmBell(), used only when
// the offscreen player is unavailable. Returns samples in -1…1.
function alarmBellPcm(bursts, SR) {
    const RING = 1.6, GAP = 0.26, RATE = 19, TAIL = 0.2;
    const P = [[1150, 0.70, 3.0], [2290, 0.70, 4.0], [3170, 1.00, 5.0], [4480, 0.60, 7.0], [6200, 0.20, 12.0]];
    const per = RING + GAP, n = Math.round((per * (bursts - 1) + RING + TAIL) * SR);
    const out = new Float32Array(n);
    const ph = P.map((_, k) => k * 1.7), amp = P.map(() => 0);
    const dec = P.map(p => Math.exp(-p[2] / SR)), damp = Math.exp(-1 / (0.045 * SR));
    const every = Math.round(SR / RATE);
    let seed = 12345, click = 0, lastN = 0;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1;
    for (let i = 0; i < n; i++) {
        const t = i / SR, b = Math.floor(t / per), inB = t - b * per;
        const ringing = b < bursts && inB < RING;
        if (ringing && Math.round(inB * SR) % every === 0) { for (let k = 0; k < P.length; k++) amp[k] += P[k][1]; click = 1; }
        let s = 0;
        for (let k = 0; k < P.length; k++) {
            ph[k] += 2 * Math.PI * P[k][0] / SR;
            s += amp[k] * Math.sin(ph[k]);
            amp[k] *= ringing ? dec[k] : dec[k] * damp;
        }
        const nz = rnd(); s += 1.5 * click * (nz - lastN); lastN = nz; click *= 0.93;
        out[i] = s;
    }
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
    const atk = Math.exp(-1 / (0.005 * SR)), rel = Math.exp(-1 / (0.06 * SR));
    let e = 0;
    for (let i = 0; i < n; i++) {
        const v = Math.abs(out[i]);
        e = v > e ? atk * e + (1 - atk) * v : rel * e + (1 - rel) * v;
        out[i] /= Math.max(e, 0.5 * pk);
    }
    pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
    const drive = 2.5, norm = Math.tanh(drive);
    for (let i = 0; i < n; i++) out[i] = Math.tanh(drive * out[i] / pk) / norm;
    const fade = Math.round(0.015 * SR);
    for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
    return out;
}

// Two-tone chime via WebAudio. Best-effort: browsers block audio until the user
// has interacted with the page, which pressing START already counts as.
let AC = null;
function beep(level) {
    if (!UI.sound) return;
    try {
        AC = AC || new (window.AudioContext || window.webkitAudioContext)();
        const notes = level === 'ok' ? [660, 880, 1320] : level === 'err' ? [440, 330, 440] : [880, 660];
        notes.forEach((f, i) => {
            const o = AC.createOscillator(), g = AC.createGain();
            o.type = 'sine'; o.frequency.value = f;
            const t0 = AC.currentTime + i * 0.16;
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
            o.connect(g); g.connect(AC.destination);
            o.start(t0); o.stop(t0 + 0.16);
        });
    } catch (_) { /* no audio */ }
}

async function start() {
    verifyMissionCentre(true);   // auto-correct / warn on mission + centre before we run
    const cfg = buildCfg();
    if (cfg.settings.roundRobinDelay < 5000) {
        logLine('WARN', 'Gaps under 5s trip the API rate limiter — 20s is the safe default');
    }
    saveCfg();
    pushOtpContext();   // so the relay knows this run's phone before OTP arrives

    // Push the PDFs first so the upload step finds them already queued.
    if (UI.files.length) await page('setFiles', { files: UI.files.slice(0, MAX_FILES) });

    const verb = $('tApi').checked ? 'startApiFlow' : 'startFlow';
    $('runPill').classList.remove('done');
    setRunning(true);
    setPaused(false, '', 0, true);
    $('alertBar').classList.remove('show');
    $('wonCard').classList.remove('show');
    UI.attempts = 0; UI.cycle = 0;
    $('stAttempts').textContent = '0';
    $('stCycle').textContent = '0';
    $('rrDate').textContent = '—';

    const r = await page(verb, cfg, 20000);
    if (!r.ok) {
        setRunning(false);
        logLine('ERR', r.error);
        setRawStageMsg(r.error);
        setConn('off', t('noTab'));
        return;
    }
    if (r.data && r.data.started === false) {
        setRunning(false);
        logLine('WARN', r.data.error || 'Already running');
        return;
    }
    logLine('OK', 'Flow started (' + ($('tApi').checked ? 'API' : 'DOM') + ' mode) — ' +
                  ((activeSet() && activeSet().name) || 'profile'));
}

async function stop() {
    call('otp_relay_stop');
    const r = await page('stopFlow', {}, 15000);
    setRunning(false);
    setPaused(false);
    setOtpRelay('off');
    logLine(r.ok ? 'INFO' : 'ERR', r.ok ? 'Stopped' : r.error);
    setStageMsgKey('stopped');
    refreshCheckpoint();
}

// ------------------------------------------------------------------
//  tools
// ------------------------------------------------------------------
async function loadCenters() {
    const hc = await page('apiHighCommissions', {}, 20000);
    if (!hc.ok || !hc.data || !hc.data.success) {
        logLine('ERR', 'Missions: ' + ((hc.data && hc.data.error) || hc.error || 'need an active session'));
        return;
    }
    const list = hc.data.missions || hc.data.data || [];
    $('missions').innerHTML = list
        .map(m => '<option>' + esc(m.name || m.missionName || m) + '</option>').join('');
    logLine('OK', list.length + ' mission(s) loaded');

    const want = $('mission').value.trim().toLowerCase();
    const hit = list.find(m => String(m.name || m.missionName || '').toLowerCase() === want);
    if (!hit || !hit.id) return;
    const ic = await page('apiIvacCenters', { commissionId: hit.id }, 20000);
    if (ic.ok && ic.data && ic.data.success) {
        const centers = ic.data.centers || ic.data.data || [];
        const names = centers.map(c => c.centerName || c.name || c);
        LIVE_CENTRES = names.slice();
        $('centers').innerHTML = names.map(n => '<option>' + esc(n) + '</option>').join('');
        logLine('OK', centers.length + ' center(s) for ' + (hit.name || want));
        verifyMissionCentre(true);   // re-check the typed centre against the live list
    }
}

async function detectStage() {
    const r = await page('detectStage', {}, 15000);
    if (!r.ok) { logLine('ERR', r.error); setConn('off', t('noTab')); return; }
    setStage(r.data, 'Detected: ' + r.data);
    logLine('INFO', 'Stage: ' + r.data);
}

async function scanDates() {
    logLine('INFO', 'Scanning the calendar…');
    const r = await page('scanDates', { months: parseInt($('scanMonths').value, 10) || 2 }, 40000);
    if (!r.ok || !r.data || r.data.success === false) {
        logLine('ERR', 'Scan: ' + ((r.data && r.data.error) || r.error));
        return;
    }
    setDates(r.data.dates);
    logLine('OK', r.data.dates.length + ' available: ' + r.data.dates.join(', '));
}

async function checkStatus() {
    const r = await page('apiCheckStatus', {}, 25000);
    if (!r.ok || !r.data || !r.data.success) {
        logLine('ERR', 'Status: ' + ((r.data && r.data.error) || r.error));
        return;
    }
    const s = r.data.status || {};
    logLine('OK', 'Status: ' + (s.fileUploadStatus || '?') +
                  ' | applicants ' + (s.numberOfApplicants != null ? s.numberOfApplicants : '?'));
    if (s.appointmentDate) setDates(s.appointmentDate);
}

async function freshToken() {
    const r = await page('freshToken', {}, 30000);
    const tok = r.ok && r.data ? r.data.token : null;
    if (tok) {
        $('tsState').textContent = t('token') + ' ' + String(tok).slice(0, 14) + '…';
        $('tsState').className = 'good';
        logLine('OK', 'Fresh Turnstile token');
    } else {
        logLine('WARN', 'No token — solve the widget on the page');
    }
}

// ------------------------------------------------------------------
//  v17: in-app dialog — replaces window.confirm() / window.prompt().
//  Chrome blocks those native dialogs inside the on-page panel (it is a
//  cross-origin iframe), which silently broke rename / delete / wipe / new key.
//  uiConfirm(msg) → Promise<boolean>,  uiPrompt(msg, value) → Promise<string|null>
// ------------------------------------------------------------------
let DLG = null;
function uiDialog(opts) {
    return new Promise((resolve) => {
        if (DLG) DLG(null);                                       // a newer question replaces an open one
        const modal = $('dlgModal'), inp = $('dlgInput'), ok = $('dlgOk'), cancel = $('dlgCancel');
        const card = modal.querySelector('.dlg-card');
        $('dlgMsg').textContent = opts.message || '';
        card.classList.toggle('danger', !!opts.danger);
        ok.textContent = opts.okText || t('dlgOk');
        cancel.textContent = t('dlgCancel');
        inp.hidden = !opts.prompt;
        inp.value = opts.prompt ? (opts.value || '') : '';
        modal.hidden = false;
        setTimeout(() => { if (opts.prompt) { inp.focus(); inp.select(); } else ok.focus(); }, 30);
        const done = (val) => {
            if (DLG !== done) return;
            DLG = null;
            modal.hidden = true;
            ok.removeEventListener('click', onOk);
            cancel.removeEventListener('click', onCancel);
            modal.removeEventListener('click', onBackdrop);
            document.removeEventListener('keydown', onKey, true);
            resolve(val);
        };
        const onOk = () => done(opts.prompt ? inp.value : true);
        const onCancel = () => done(opts.prompt ? null : false);
        const onBackdrop = (e) => { if (e.target === modal) onCancel(); };
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
            else if (e.key === 'Enter' && (opts.prompt ? document.activeElement === inp : true)) { e.preventDefault(); onOk(); }
        };
        DLG = done;
        ok.addEventListener('click', onOk);
        cancel.addEventListener('click', onCancel);
        modal.addEventListener('click', onBackdrop);
        document.addEventListener('keydown', onKey, true);
    });
}
function uiConfirm(message, okText, danger) { return uiDialog({ message, okText, danger }); }
function uiPrompt(message, value) { return uiDialog({ message, value, prompt: true }); }

// ------------------------------------------------------------------
//  v17: payment link — copied by itself when the payment page arrives
//  (background.js copies it through the offscreen document), plus a COPY
//  button that always works: this window's clipboard → background copy →
//  select the text for Ctrl+C.
// ------------------------------------------------------------------
function flashPayCopied() {
    const btn = $('payOpen'), card = $('payCard');
    btn.textContent = t('payCopied'); btn.classList.add('done'); card.classList.add('copied');
    clearTimeout(flashPayCopied.tm);
    flashPayCopied.tm = setTimeout(() => { btn.textContent = t('payCopy'); btn.classList.remove('done'); card.classList.remove('copied'); }, 2500);
}
async function copyPayLink(quiet) {
    const url = $('payUrl').value;
    if (!url) return false;
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch (_) { ok = false; }
    if (!ok) { const r = await call('copy_text', { text: url }); ok = !!(r && r.success); }
    if (ok) { flashPayCopied(); if (!quiet) logLine('OK', 'Payment link copied'); }
    else { $('payUrl').focus(); $('payUrl').select(); if (!quiet) logLine('WARN', 'Clipboard blocked — the link is selected, press Ctrl+C'); }
    return ok;
}
// A link captured while this window was closed: show it for the person it belongs to.
async function restorePayLink() {
    if ($('payUrl').value) return;
    try {
        const st = await chrome.storage.local.get(['lastPaymentUrl', 'lastPaymentAt', 'lastPaymentProfile']);
        const set = activeSet();
        const mine = !st.lastPaymentProfile || (set && set.name === st.lastPaymentProfile);
        if (st.lastPaymentUrl && mine && Date.now() - (st.lastPaymentAt || 0) < 30 * 60 * 1000) {
            $('payUrl').value = st.lastPaymentUrl;
            $('payOpen').disabled = false;
            $('payCard').classList.add('live');
        }
    } catch (_) {}
}

// ------------------------------------------------------------------
//  boot
// ------------------------------------------------------------------
function showTab(name) {
    qsa('.tab').forEach(x => x.classList.toggle('active', x.dataset.tab === name));
    qsa('.pane').forEach(x => x.classList.remove('active'));
    $('pane-' + name).classList.add('active');
}

async function init() {
    if (IN_PANEL) document.body.classList.add('in-panel');
    // Language + alert prefs first so the very first paint is in the right language.
    const pref = await chrome.storage.local.get([UI_LANG_KEY, SOUND_KEY, 'visaAlertLang']);
    UI.sound = pref[SOUND_KEY] !== false;
    $('alertSound').checked = UI.sound;
    $('alertLang').value = pref.visaAlertLang || 'bn';
    applyLang(pref[UI_LANG_KEY] || 'en');
    wireOtp();

    await loadProfiles();
    const relayBase = await call('otp_relay_base');
    if (!relayBase || !relayBase.result) OTP.relay = false;
    await restorePayLink();     // v17: a payment link captured while this window was closed
    renderOtpPanel();
    seedMissionCentreLists();
    renderLog();
    setRunning(false);
    pushOtpContext();           // hand background the active phone + pair code

    // tabs
    qsa('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));


    // profile controls
    $('profAdd').addEventListener('click', addProfile);
    $('profRename').addEventListener('click', renameProfile);
    $('profDelete').addEventListener('click', deleteProfile);

    $('startBtn').addEventListener('click', start);
    $('stopBtn').addEventListener('click', stop);
    $('pauseBtn').addEventListener('click', togglePause);
    $('mSignin').addEventListener('click', () => busyBtn('mSignin', manualSignin));
    $('mOtpBtn').addEventListener('click', () => busyBtn('mOtpBtn', manualOtp));
    $('mOtpCode').addEventListener('input', () => {
        $('mOtpCode').value = $('mOtpCode').value.replace(/\D/g, '').slice(0, 6);
        if ($('mOtpCode').value.length === 6) busyBtn('mOtpBtn', manualOtp);
    });
    $('mUploadAll').addEventListener('click', () => busyBtn('mUploadAll', manualUploadAll));
    $('mSlot').addEventListener('click', () => busyBtn('mSlot', manualSlot));
    $('upStrip').addEventListener('click', () => showTab('manual'));
    $('alertClose').addEventListener('click', () => $('alertBar').classList.remove('show'));
    qsa('#langSw button').forEach(b => b.addEventListener('click', () => {
        applyLang(b.dataset.lang);
        chrome.storage.local.set({ [UI_LANG_KEY]: LANG });
    }));
    $('alertLang').addEventListener('change', () => call('alert_lang', { lang: $('alertLang').value }));
    $('alertSound').addEventListener('change', () => {
        UI.sound = $('alertSound').checked;
        chrome.storage.local.set({ [SOUND_KEY]: UI.sound });
    });
    $('alertTest').addEventListener('click', () => call('alert_test', { code: 'cooldown' }));
    const vol = await chrome.storage.local.get(['visaAlertVolume']);
    const v0 = Math.round(((vol.visaAlertVolume != null) ? vol.visaAlertVolume : 0.9) * 100);
    $('alertVolume').value = v0; $('alertVolumeVal').textContent = v0 + '%';
    $('alertVolume').addEventListener('input', () => { $('alertVolumeVal').textContent = $('alertVolume').value + '%'; });
    $('alertVolume').addEventListener('change', () => {
        chrome.storage.local.set({ visaAlertVolume: Number($('alertVolume').value) / 100 });
    });
    qsa('[data-snd]').forEach(b => b.addEventListener('click', () =>
        call('sound_test', { sound: b.dataset.snd, times: Number(b.dataset.times) || 1 })));
    $('otpSend').addEventListener('click', sendOtp);
    $('pdfPrimary').addEventListener('change', onPickPrimary);
    $('pdfOthers').addEventListener('change', onPickOthers);
    $('pdfReplace').addEventListener('change', onPickReplace);
    // v19: light / dark theme (device-wide)
    const th = await chrome.storage.local.get(['visaUiTheme']);
    document.body.classList.toggle('light', th.visaUiTheme === 'light');
    $('themeBtn').addEventListener('click', () => {
        const light = !document.body.classList.contains('light');
        document.body.classList.toggle('light', light);
        chrome.storage.local.set({ visaUiTheme: light ? 'light' : 'dark' });
    });
    $('clearFiles').addEventListener('click', () => { UI.files = []; $('fileWarn').classList.remove('show'); syncFiles(); });
    $('loadCentersBtn').addEventListener('click', loadCenters);
    $('stageBtn').addEventListener('click', detectStage);
    $('scanBtn').addEventListener('click', scanDates);
    $('statusBtn').addEventListener('click', checkStatus);
    $('tokenBtn').addEventListener('click', freshToken);
    $('closeBtn').addEventListener('click', async () => {
        const r = await page('dismissPopups', {}, 10000);
        logLine('INFO', r.ok && r.data && r.data.ok ? 'Popup closed' : 'No popup found');
    });
    $('wipeBtn').addEventListener('click', async () => {
        if (!await uiConfirm(t('qWipe'), t('dlgWipe'), true)) return;
        const s = activeSet();
        if (s) { const keep = s.name; Object.assign(s, blankSet(keep)); }
        persistProfiles();
        paintSetToUI(activeSet());
        await syncFiles(true);
        logLine('INFO', 'Current profile reset');
    });
    // v15.6: COPY only — never opens the link (a 2nd tab = a 2nd payment session).
    // v17: falls back to the background copy, then to selecting the text.
    $('payOpen').addEventListener('click', () => copyPayLink(false));
    $('payUrl').addEventListener('focus', () => $('payUrl').select());

    // v16.1: 👁 show / hide on the RUN tab's phone (ID) and password fields. Only the
    // input's type flips (tel|text ⇄ password); the value, saving and sign-in are untouched.
    const EYE_SVG = {
        show: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
        hide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/></svg>'
    };
    const paintEye = (btn) => {
        const visible = $(btn.dataset.eye).type !== 'password';
        btn.innerHTML = visible ? EYE_SVG.hide : EYE_SVG.show;      // icon = what a click will do
        btn.setAttribute('aria-pressed', visible ? 'true' : 'false');
        btn.classList.toggle('on', visible);
    };
    qsa('.eye[data-eye]').forEach(btn => {
        paintEye(btn);
        btn.addEventListener('mousedown', (e) => e.preventDefault());   // keep the caret in the field
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const inp = $(btn.dataset.eye);
            inp.type = inp.type === 'password' ? btn.dataset.shownType : 'password';
            paintEye(btn);
        });
    });

    // OTP relay controls
    $('otpRelayToggle').addEventListener('change', () => {
        OTP.relay = $('otpRelayToggle').checked;
        chrome.storage.local.set({ [OTP_KEY]: OTP });
        pushOtpContext();
        logLine('INFO', 'Phone OTP auto-fill ' + (OTP.relay ? 'ON' : 'OFF'));
    });
    $('otpPairCopy').addEventListener('click', () => {
        navigator.clipboard.writeText(OTP.pairCode || '').then(
            () => logLine('OK', 'Client key copied'), () => {});
    });
    $('otpPairNew').addEventListener('click', async () => {
        if (!await uiConfirm(t('qNewKey'), t('dlgNew'))) return;
        OTP.pairCode = mintPairCode();
        chrome.storage.local.set({ [OTP_KEY]: OTP });
        renderOtpPanel();
        pushOtpContext();
        logLine('INFO', 'New pair code generated');
    });

    // Session (cookie) copy/paste modal
    wireCookieModal();

    // Preferred-date calendar picker
    wireDatePicker();

    // Detach: ask the content script to mount the movable panel, then close this
    // popup so there aren't two consoles fighting over the same run.
    $('panelBtn').addEventListener('click', async () => {
        const r = await call('openPanel', {});
        if (r && r.success) window.close();
        else logLine('ERR', (r && r.error) || 'Open the IVAC tab first');
    });

    // Field changes fold into the active profile (and refresh the relay routing
    // when the phone is edited).
    CFG_KEYS.forEach(k => $(k).addEventListener('change', saveCfg));
    TOGGLES.forEach(k => $(k).addEventListener('change', saveCfg));

    // Verify mission + centre the moment they're edited (quiet auto-correct).
    $('mission').addEventListener('change', () => verifyMissionCentre(false));
    $('center').addEventListener('change', () => verifyMissionCentre(false));

    // Handshake: also tells us which stage the page is already on, so reopening
    // the popup mid-run picks the rail back up instead of showing a blank slate.
    await refreshCheckpoint();
    const p = await page('ping', {}, 10000);
    if (p.ok && p.data) {
        UI.connVer = p.data.version || '?';
        setConn('on', t('connEngine', { v: UI.connVer }));
        if (p.data.stage) setStage(p.data.stage, 'Detected: ' + p.data.stage);
        if (p.data.running) setRunning(true);
        if (p.data.paused) setPaused(true, p.data.pauseReason, p.data.pauseUntil);
        renderCheckpoint();
        if (UI.checkpoint && UI.checkpoint.active && UI.checkpoint.progress) {
            const pg = UI.checkpoint.progress;
            if (pg.attempt) { UI.attempts = pg.attempt; $('stAttempts').textContent = pg.attempt; }
            if (pg.cycle) { UI.cycle = pg.cycle; $('stCycle').textContent = pg.cycle; }
            if (pg.lastDate) $('rrDate').textContent = pg.lastDate;
        }
        if (p.data.token) {
            $('tsState').textContent = t('token') + ' ' + String(p.data.token).slice(0, 14) + '…';
            $('tsState').className = 'good';
        }
        // The page's content scripts re-inject fresh on every reload, so the driver's
        // copy of the queue is gone even though ours survived. Re-push the restored
        // files so the upload step finds them without a re-upload.
        if (UI.files.length) {
            await page('setFiles', { files: UI.files.slice(0, MAX_FILES) });
            const us = await page('getUploadState', {}, 10000);
            if (us.ok && us.data && us.data.files) { UI.up = us.data; renderUploads(); }
            logLine('INFO', UI.files.length + ' queued PDF(s) restored after reload (' +
                            ((activeSet() && activeSet().name) || 'profile') + ')');
        }
        logLine('OK', 'Connected to the IVAC tab');
    } else {
        setConn('off', t('noTab'));
        setStageMsgKey('openSiteReopen');
        logLine('WARN', p.error || 'No IVAC tab found');
    }
}

// ------------------------------------------------------------------
//  Session (cookie) copy / paste
//  Moves a signed-in IVAC session between computers or profiles. The
//  string is base64(JSON) of the site cookies — portable and easy to
//  send over chat. Requires the "cookies" permission + host access,
//  both already in manifest.json.
// ------------------------------------------------------------------
function sessMsg(kind, text) {
    const el = $('sessMsg');
    el.className = 'ckm-msg ' + (kind || 'info');
    el.textContent = text || '';
}

function openCookieModal() {
    $('sessOut').value = '';
    $('sessIn').value = '';
    sessMsg('info', '');
    $('cookieModal').hidden = false;
}
function closeCookieModal() { $('cookieModal').hidden = true; }

async function collectSessionCookies() {
    const seen = new Set();
    const out = [];
    for (const domain of SESSION_DOMAINS) {
        let list = [];
        try { list = await chrome.cookies.getAll({ domain }); } catch (_) { list = []; }
        for (const c of list) {
            const id = c.name + '|' + c.domain + '|' + c.path;
            if (seen.has(id)) continue;
            seen.add(id);
            out.push({
                name: c.name, value: c.value, domain: c.domain, path: c.path,
                secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
                hostOnly: c.hostOnly,
                expirationDate: c.session ? undefined : c.expirationDate
            });
        }
    }
    return out;
}

// The IVAC login is NOT a cookie: after sign-in the site keeps a Bearer token in
// the page's own storage, and page.js holds the live copy. So a session =
// cookies + the IVAC tab's local/sessionStorage + that token. Copying only
// cookies is why the box came back empty.
const IVAC_TAB_GLOBS = ['https://appointment.ivacbd.com/*', 'https://ivacbd.com/*'];
const JWT_RE = /eyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]{6,}/;

async function findIvacTab() {
    let tabs = [];
    try { tabs = await chrome.tabs.query({ url: IVAC_TAB_GLOBS }); } catch (_) { tabs = []; }
    if (!tabs.length) return null;
    tabs.sort((a, b) =>
        ((/appointment\./.test(b.url) ? 1 : 0) - (/appointment\./.test(a.url) ? 1 : 0)) ||
        ((b.active ? 1 : 0) - (a.active ? 1 : 0)) ||
        ((b.lastAccessed || 0) - (a.lastAccessed || 0)));
    return tabs[0];
}
function waitTabComplete(tabId, timeoutMs) {
    return new Promise((resolve) => {
        let done = false;
        const finish = () => { if (done) return; done = true; try { chrome.tabs.onUpdated.removeListener(fn); } catch (_) {} clearTimeout(tm); resolve(); };
        const fn = (id, info) => { if (id === tabId && info.status === 'complete') finish(); };
        const tm = setTimeout(finish, timeoutMs || 20000);
        chrome.tabs.onUpdated.addListener(fn);
        chrome.tabs.get(tabId).then(tb => { if (tb && tb.status === 'complete') finish(); }).catch(finish);
    });
}
// Primary read: the extension's own bus (background -> content -> page.js), the
// same proven channel the token detection and START use. page.js runs in the
// page's MAIN world where the login token actually lives.
async function readSessionViaBus() {
    const r = await page('exportSession', {}, 8000);
    return (r.ok && r.data && r.data.origin) ? r.data : null;
}
// Fallback read: direct MAIN-world injection, if the bus has no live tab.
async function readSessionViaScripting() {
    const tab = await findIvacTab();
    if (!tab) return null;
    try {
        const [res] = await chrome.scripting.executeScript({
            target: { tabId: tab.id }, world: 'MAIN',
            func: () => {
                const dump = (st) => { const o = {}; try { for (let i = 0; i < st.length; i++) { const k = st.key(i); o[k] = st.getItem(k); } } catch (_) {} return o; };
                const bus = window.__IVK__;
                return { origin: location.origin, local: dump(window.localStorage), session: dump(window.sessionStorage), token: (bus && bus.S && bus.S.authToken) || null };
            }
        });
        return (res && res.result) || null;
    } catch (_) { return null; }
}
function sessStoreCount(st) { return st ? Object.keys(st.local || {}).length + Object.keys(st.session || {}).length : 0; }
function sessHasLogin(payload) {
    const st = payload.storage || {};
    if (st.token) return true;
    const kv = Object.assign({}, st.local, st.session);
    if (Object.entries(kv).some(([k, v]) => /token|auth|jwt|bearer/i.test(k) || JWT_RE.test(String(v || '')))) return true;
    return (payload.cookies || []).some(c => /token|auth|session|jwt/i.test(c.name) || JWT_RE.test(c.value || ''));
}

async function copySession() {
    const btn = $('sessCopy');
    btn.disabled = true;
    sessMsg('info', t('ckmWorking'));
    try {
        let storage = await readSessionViaBus();
        if (!storage) storage = await readSessionViaScripting();
        const cookies = await collectSessionCookies();
        const nStore = sessStoreCount(storage);

        if (!cookies.length && !nStore && !(storage && storage.token)) {
            const haveTab = storage || await findIvacTab();
            sessMsg('err', haveTab ? t('ckmNoCookies') : t('ckmNoTab'));
            return;
        }
        const payload = { v: 2, app: 'ivac-visa-kit', t: Date.now(), cookies, storage };
        const str = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
        $('sessOut').value = str;
        let clip = true;
        try { await navigator.clipboard.writeText(str); }
        catch (_) { clip = false; $('sessOut').focus(); $('sessOut').select(); }

        if (!sessHasLogin(payload)) sessMsg('err', t('ckmNoLogin'));
        else sessMsg('ok', clip ? t('ckmCopied') : t('ckmCopiedManual'));
        logLine('OK', 'Session copied - ' + cookies.length + ' cookies, ' + nStore + ' storage keys, token ' + (storage && storage.token ? 'yes' : 'no'));
    } catch (e) {
        sessMsg('err', t('ckmErr', { e: (e && e.message) || e }));
        logLine('ERR', 'Session copy failed: ' + ((e && e.message) || e));
    } finally { btn.disabled = false; }
}

function cookieSetUrl(c) {
    const host = (c.domain || '').replace(/^\./, '');
    return (c.secure ? 'https://' : 'http://') + host + (c.path || '/');
}
// Write storage + token back through the bus; fall back to direct injection.
async function writeSessionToTab(st) {
    const r = await page('importSession', st, 8000);
    if (r.ok && r.data && r.data.ok) return { ok: true, n: r.data.n || 0 };
    let tab = await findIvacTab();
    if (!tab) { tab = await chrome.tabs.create({ url: st.origin + '/', active: !IN_PANEL }); await waitTabComplete(tab.id); }
    else if (!String(tab.url || '').startsWith(st.origin)) { await chrome.tabs.update(tab.id, { url: st.origin + '/' }); await waitTabComplete(tab.id); }
    const [res] = await chrome.scripting.executeScript({
        target: { tabId: tab.id }, world: 'MAIN', args: [st],
        func: (st) => {
            if (location.origin !== st.origin) return { ok: false, origin: location.origin };
            let n = 0;
            try { for (const [k, v] of Object.entries(st.local || {})) { localStorage.setItem(k, v); n++; } } catch (_) {}
            try { for (const [k, v] of Object.entries(st.session || {})) { sessionStorage.setItem(k, v); n++; } } catch (_) {}
            const bus = window.__IVK__;
            if (st.token && bus && bus.S) bus.S.authToken = st.token;
            return { ok: true, n };
        }
    });
    const w = (res && res.result) || { ok: false };
    if (!w.ok) throw new Error('could not write to ' + (w.origin || 'the IVAC tab'));
    return { ok: true, n: w.n || 0, tabId: tab.id };
}

async function pasteSession() {
    const btn = $('sessPaste');
    let raw = ($('sessIn').value || '').trim();
    if (!raw) {
        try { raw = (await navigator.clipboard.readText() || '').trim(); $('sessIn').value = raw; }
        catch (_) { sessMsg('err', t('ckmClipFail')); return; }
    }
    if (!raw) { sessMsg('err', t('ckmPasteEmpty')); return; }

    let payload;
    try { payload = JSON.parse(decodeURIComponent(escape(atob(raw.replace(/\s+/g, ''))))); }
    catch (_) { try { payload = JSON.parse(raw); } catch (_2) { payload = null; } }
    const hasCookies = payload && Array.isArray(payload.cookies) && payload.cookies.length;
    const st = payload && payload.storage;
    if (!payload || (!hasCookies && !(st && st.origin))) { sessMsg('err', t('ckmPasteBad')); return; }

    btn.disabled = true;
    sessMsg('info', t('ckmWorking'));
    try {
        let ok = 0, fail = 0;
        for (const c of (payload.cookies || [])) {
            if (!c || !c.name) { fail++; continue; }
            const set = { url: cookieSetUrl(c), name: c.name, value: c.value || '', path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly };
            if (!c.hostOnly && c.domain) set.domain = c.domain;
            if (c.sameSite && c.sameSite !== 'unspecified') set.sameSite = c.sameSite;
            if (typeof c.expirationDate === 'number') set.expirationDate = c.expirationDate;
            try { (await chrome.cookies.set(set)) ? ok++ : fail++; } catch (_) { fail++; }
        }
        let wrote = 0;
        if (st && st.origin) {
            const w = await writeSessionToTab(st);
            wrote = w.n || 0;
            const tab = w.tabId ? { id: w.tabId } : await findIvacTab();
            if (tab) setTimeout(() => { chrome.tabs.reload(tab.id).catch(() => {}); }, IN_PANEL ? 900 : 300);
        }
        if (ok || wrote || (st && st.token)) {
            sessMsg('ok', (st && st.origin) ? t('ckmPasteOk') : t('ckmPasteCookies', { n: ok }));
            logLine('OK', 'Session restored - ' + ok + ' cookies, ' + wrote + ' storage keys' + (st && st.token ? ', token' : '') + (fail ? ' (' + fail + ' cookies skipped)' : ''));
        } else {
            sessMsg('err', t('ckmPasteBad'));
            logLine('ERR', 'Session paste failed - nothing applied');
        }
    } catch (e) {
        sessMsg('err', t('ckmErr', { e: (e && e.message) || e }));
        logLine('ERR', 'Session paste failed: ' + ((e && e.message) || e));
    } finally { btn.disabled = false; }
}

function wireCookieModal() {
    $('cookieBtn').addEventListener('click', openCookieModal);
    $('cookieClose').addEventListener('click', closeCookieModal);
    $('cookieModal').addEventListener('click', (e) => { if (e.target === $('cookieModal')) closeCookieModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('cookieModal').hidden) closeCookieModal(); });
    $('sessCopy').addEventListener('click', copySession);
    $('sessPaste').addEventListener('click', pasteSession);
}


// ------------------------------------------------------------------
//  Preferred dates — calendar picker (up to 4 dates, click order = priority)
//  The hidden #prefDates input keeps the old "YYYY-MM-DD, YYYY-MM-DD" format,
//  so saving, profiles and buildCfg() work exactly as before.
// ------------------------------------------------------------------
const DP_MAX = 4;
const DP = { view: null };
function dpPad(n) { return String(n).padStart(2, '0'); }
function dpIso(d) { return d.getFullYear() + '-' + dpPad(d.getMonth() + 1) + '-' + dpPad(d.getDate()); }
function dpToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function dpGet() {
    return ($('prefDates').value || '').split(',').map(s => s.trim())
        .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)).slice(0, DP_MAX);
}
function dpSet(list) {
    // Keep CLICK ORDER — first picked = priority #1 (tried first). No sorting.
    const uniq = [...new Set(list)].slice(0, DP_MAX);
    $('prefDates').value = uniq.join(', ');
    $('prefDates').dispatchEvent(new Event('change'));
}
function dpLabel(iso, withYear) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const loc = LANG === 'bn' ? 'bn-BD' : 'en-GB';
    return dt.toLocaleDateString(loc, withYear
        ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }
        : { day: 'numeric', month: 'short' });
}
function dpRenderChips() {
    const sel = dpGet();
    const box = $('dpChips');
    box.innerHTML = '';
    if (!sel.length) {
        const ph = document.createElement('span');
        ph.className = 'dp-ph'; ph.textContent = t('dpPh');
        box.appendChild(ph);
    }
    sel.forEach((iso, i) => {
        const c = document.createElement('span');
        c.className = 'dp-chip'; c.title = dpLabel(iso, true);
        c.innerHTML = '<span class="n">' + (i + 1) + '</span>' + esc(dpLabel(iso, false)) +
                      '<span class="x" role="button" aria-label="Remove">✕</span>';
        c.querySelector('.x').addEventListener('click', (e) => {
            e.stopPropagation();
            dpSet(dpGet().filter(d => d !== iso));
            dpRender();
        });
        box.appendChild(c);
    });
    const cnt = $('dpCount');
    cnt.textContent = sel.length + ' / ' + DP_MAX;
    cnt.classList.toggle('full', sel.length >= DP_MAX);
}
function dpRenderCal() {
    const today = dpToday();
    if (!DP.view) {
        const first = dpGet()[0];
        DP.view = first ? new Date(first.slice(0, 7) + '-01T00:00:00') : new Date(today.getFullYear(), today.getMonth(), 1);
    }
    const v = DP.view, y = v.getFullYear(), m = v.getMonth();
    const loc = LANG === 'bn' ? 'bn-BD' : 'en-GB';
    $('dpMonth').textContent = v.toLocaleDateString(loc, { month: 'long', year: 'numeric' });
    $('dpPrev').disabled = (y < today.getFullYear()) || (y === today.getFullYear() && m <= today.getMonth());
    $('dpDow').innerHTML = t('dpDow').split(',').map(n => '<span>' + esc(n) + '</span>').join('');
    const sel = dpGet();
    const full = sel.length >= DP_MAX;
    const startCol = (new Date(y, m, 1).getDay() + 1) % 7;   // week starts Saturday
    const days = new Date(y, m + 1, 0).getDate();
    const todayIso = dpIso(today);
    const grid = $('dpGrid');
    grid.innerHTML = '';
    for (let i = 0; i < startCol; i++) {
        const b = document.createElement('span'); b.className = 'dp-day blank'; grid.appendChild(b);
    }
    for (let d = 1; d <= days; d++) {
        const dt = new Date(y, m, d);
        const iso = dpIso(dt);
        const idx = sel.indexOf(iso);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'dp-day' + (idx >= 0 ? ' sel' : '') + (iso === todayIso ? ' today' : '');
        b.innerHTML = d + (idx >= 0 ? '<i>' + (idx + 1) + '</i>' : '');
        b.title = dpLabel(iso, true);
        b.disabled = dt < today || (full && idx < 0);
        b.addEventListener('click', () => {
            const cur = dpGet();
            dpSet(cur.includes(iso) ? cur.filter(x => x !== iso) : cur.concat(iso));
            dpRender();
        });
        grid.appendChild(b);
    }
    const hint = $('dpHint');
    hint.textContent = full ? t('dpFull', { n: DP_MAX }) : t('dpHint', { left: DP_MAX - sel.length });
    hint.classList.toggle('warn', full);
}
function dpRender() { dpRenderChips(); if (!$('dpPop').hidden) dpRenderCal(); }
function dpOpen(open) {
    $('dpPop').hidden = !open;
    $('dpField').setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { DP.view = null; dpRenderCal(); }
}
function wireDatePicker() {
    const inp = $('prefDates');
    // Re-render whenever code sets .value (profile switch, wipe, restore).
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(inp, 'value', {
        get() { return proto.get.call(this); },
        set(v) { proto.set.call(this, v); try { dpRenderChips(); if (!$('dpPop').hidden) dpRenderCal(); } catch (_) {} }
    });
    $('dpField').addEventListener('click', () => dpOpen($('dpPop').hidden));
    $('dpField').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dpOpen($('dpPop').hidden); }
        if (e.key === 'Escape') dpOpen(false);
    });
    $('dpPrev').addEventListener('click', () => { DP.view = new Date(DP.view.getFullYear(), DP.view.getMonth() - 1, 1); dpRenderCal(); });
    $('dpNext').addEventListener('click', () => { DP.view = new Date(DP.view.getFullYear(), DP.view.getMonth() + 1, 1); dpRenderCal(); });
    $('dpClear').addEventListener('click', () => { dpSet([]); dpRender(); });
    $('dpDone').addEventListener('click', () => dpOpen(false));
    // Outside click closes it. A just-re-rendered day/chip is detached by now —
    // that click came from inside, so ignore it.
    document.addEventListener('click', (e) => {
        if (!e.target.isConnected || $('dpick').contains(e.target)) return;
        dpOpen(false);
    });
    dpRenderChips();
}

document.addEventListener('DOMContentLoaded', init);
