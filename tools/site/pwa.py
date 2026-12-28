"""The optional installed-app settings, kept outside the chapter text."""
def body(L):
    t = L
    def button(id, en, fa, primary=False, extra=''):
        return f'<button type="button" id="{id}" class="{"primary" if primary else ""}" {extra}>{t(en,fa)}</button>'
    status = lambda id: f'<p class="app-status" id="{id}" role="status" aria-live="polite"></p>'
    # Apple's own button names stay in English: that is how most phones with a Persian reader show them.
    share = t('In Safari, open the page menu beside the address and tap Share. If a Share button is already showing, tap that.',
              'در Safari، منوی صفحه را کنارِ نشانیِ سایت باز کنید و Share را بزنید. اگر خودِ دکمهٔ Share پیداست، همان را بزنید.')
    add = t('Tap Add to Home Screen, leave Open as Web App on, then tap Add.', 'Add to Home Screen را بزنید، Open as Web App را روشن بگذارید و Add را بزنید.')
    digits = str.maketrans('0123456789', t('0123456789', '۰۱۲۳۴۵۶۷۸۹'))
    return f'''<main id="main" class="wrap app-page">
<span class="kicker">{t('Your study, wherever you are','مطالعه، هر جا که هستید')}</span>
<h1>{t('Epis on your device','Epis روی دستگاهِ شما')}</h1>
<p class="app-lede">{t('Install the guide, keep a copy for offline reading, and choose the study tools you want. You can read everything without an account.','راهنما را نصب کنید، نسخه‌ای برای خواندنِ بی‌اینترنت نگه دارید و ابزارهای دلخواهتان را انتخاب کنید. خواندنِ همهٔ مطالب به حساب نیاز ندارد.')}</p>
<div class="app-grid" id="epis-app">
<section class="app-card" aria-labelledby="install-title"><h2 id="install-title">{t('Add to Home Screen','افزودن به صفحهٔ اصلی')}</h2>
<div id="install-help"><p>{t('On iPhone or iPad:','در آیفون یا آیپد:')}</p><ol class="app-steps"><li>{share}</li><li>{add}</li><li>{t('From then on, open the app from its new icon.','از آن به بعد، برنامه را از نمادِ تازه‌اش باز کنید.')}</li></ol></div>
<div class="app-actions">{button('app-install','Install Epis','نصبِ Epis',True,'hidden')}</div>{status('install-status')}
<p class="app-help">{t('The installed app opens without the Safari address bar and has its own place in the app switcher.','نسخهٔ نصب‌شده بدونِ نوارِ نشانیِ Safari باز می‌شود و در فهرستِ برنامه‌های باز جای خودش را دارد.')}</p></section>
<section class="app-card" aria-labelledby="offline-title"><h2 id="offline-title">{t('Read offline','خواندنِ بی‌اینترنت')}</h2>
<p>{t('Save the chapters, concepts, Deeper study pages and their reading assets on this device. Audio is saved separately, one chapter at a time, from Listen.','فصل‌ها، مفاهیم، مطالعه‌های عمیق‌تر و فایل‌های لازمِ خواندن را روی همین دستگاه ذخیره کنید. صدا جداگانه، فصل‌به‌فصل، از بخشِ «شنیدن» ذخیره می‌شود.')}</p>
<div class="app-actions">{button('app-offline','Save for offline reading','ذخیره برای خواندنِ بی‌اینترنت',True)}{button('app-persist','Keep device storage','نگه‌داشتنِ حافظهٔ دستگاه')}</div>
<progress id="offline-progress" value="0" max="100" hidden></progress>{status('offline-status')}
<p class="app-help">{t('Keep the app open while saving. Device storage is limited; keep an exported backup of important notes.','هنگامِ ذخیره برنامه را باز نگه دارید. حافظهٔ دستگاه محدود است؛ از یادداشت‌های مهم نسخهٔ پشتیبانِ جداگانه نگه دارید.')}</p></section>
<section class="app-card wide" aria-labelledby="passkey-title"><h2 id="passkey-title">{t('Passkey sign-in and study sync','ورود با کلیدِ عبور و همگام‌سازیِ مطالعه')}</h2>
<p>{t('A passkey lets your device verify you with Face ID, Touch ID or its passcode. If you create an account here, your notes, progress, review schedule and reading preferences are saved on our study server and merged across signed-in devices. Photos, recordings, location and AI keys are not included.','کلیدِ عبور به دستگاه اجازه می‌دهد با Face ID، Touch ID یا رمزِ دستگاه هویتتان را تأیید کند. با ساختنِ حساب در اینجا، یادداشت‌ها، پیشرفت، برنامهٔ مرور و تنظیماتِ خواندن روی سرورِ مطالعهٔ ما ذخیره و میانِ دستگاه‌های واردشده همگام می‌شوند. عکس، ضبطِ صدا، موقعیت و کلیدهای هوش مصنوعی در این همگام‌سازی نیستند.')}</p>
<div id="passkey-signed-out"><label for="passkey-name">{t('Name for a new account','نام برای حسابِ تازه')}</label><input id="passkey-name" autocomplete="nickname" maxlength="80">
<div class="app-actions">{button('passkey-create','Create account with a passkey','ساختنِ حساب با کلیدِ عبور',True)}{button('passkey-login','Sign in with a passkey','ورود با کلیدِ عبور')}</div></div>
<div id="passkey-signed-in" hidden><p id="passkey-user"></p><div class="app-actions">{button('passkey-sync','Sync now','همگام‌سازی اکنون',True)}{button('passkey-logout','Sign out','خروج')}{button('passkey-delete','Delete server account','حذفِ حساب از سرور')}</div></div>
{status('passkey-status')}<p class="app-help">{t('Passkey sync is separate from Google Drive sync. If you are signed in with Google here, your study stays in Google Drive and the passkey is used only for reminders. Keep the passkey in a password manager that you can access on your other devices.','این حساب از همگام‌سازیِ گوگل‌درایو جداست. اگر اینجا با گوگل وارد شده باشید، مطالعه‌تان در گوگل‌درایو می‌ماند و کلیدِ عبور فقط برای یادآوری به کار می‌رود. کلیدِ عبور را در مدیرِ رمزهایی نگه دارید که روی دستگاه‌های دیگرتان هم در دسترس است.')}</p>
</section>
<section class="app-card" aria-labelledby="reminder-title"><h2 id="reminder-title">{t('Study reminders','یادآوریِ مطالعه')}</h2>
<p>{t('Get one study reminder a day, at the hour you choose.','هر روز، در ساعتی که خودتان انتخاب می‌کنید، یک یادآوریِ مطالعه بگیرید.')}</p>
<div id="reminder-install" hidden><p><b>{t('On iPhone and iPad, reminders work only in the installed app, not in the browser.','در آیفون و آیپد، یادآوری فقط در نسخهٔ نصب‌شده کار می‌کند، نه در مرورگر.')}</b> {t('Do this once:','یک بار این چند قدم را انجام دهید:')}</p>
<ol class="app-steps"><li>{share}</li><li>{add}</li><li>{t('Open the app from its new icon, “Epistemology”. In the user menu, tap Install and device tools to come back to this page.','برنامه را از نمادِ تازه‌اش، «معرفت‌شناسی»، باز کنید. در منوی کاربر، «نصب و ابزارهای دستگاه» را بزنید تا به همین صفحه برسید.')}</li><li>{t('There, sign in with a passkey and tap Enable reminders.','آنجا با کلیدِ عبور وارد شوید و «فعال کردنِ یادآوری» را بزنید.')}</li></ol></div>
<p id="reminder-none" hidden>{t('This browser cannot show reminders. An iPhone or iPad needs iOS 16.4 or later; on a computer or Android phone, use an up-to-date browser.','این مرورگر نمی‌تواند یادآوری نشان دهد. آیفون و آیپد iOS ۱۶٫۴ یا تازه‌تر می‌خواهند؛ روی کامپیوتر یا گوشیِ اندروید، از یک مرورگرِ به‌روز استفاده کنید.')}</p>
<div id="reminder-tools"><p id="reminder-signin" hidden>{t('First, <a href="#passkey-title">sign in with a passkey</a> on this page.','اول در همین صفحه <a href="#passkey-title">با کلیدِ عبور وارد شوید</a>.')}</p>
<label for="reminder-hour">{t('Hour, in your current time zone','ساعت، در منطقهٔ زمانیِ کنونیِ شما')}</label><select id="reminder-hour">{''.join(f'<option value="{h}"{" selected" if h==18 else ""}>{f"{h:02d}:00".translate(digits)}</option>' for h in range(24))}</select>
<div class="app-actions">{button('reminder-on','Enable reminders','فعال کردنِ یادآوری',True)}{button('reminder-test','Send a test','فرستادنِ آزمایشی')}{button('reminder-off','Disable reminders','خاموش کردنِ یادآوری')}</div></div>{status('reminder-status')}
<p class="app-help">{t('The icon badge shows questions due for review when your system supports badges and notification permission is granted. Notification delivery depends on your device and Focus settings.','اگر دستگاه از نشانِ برنامه پشتیبانی کند و اجازهٔ اعلان داده باشید، شمارِ پرسش‌های آمادهٔ مرور روی نماد می‌آید. رسیدنِ اعلان به دستگاه و تنظیماتِ تمرکزِ شما هم بستگی دارد.')}</p></section>
<section class="app-card" aria-labelledby="reading-title"><h2 id="reading-title">{t('Reading and device backup','خواندن و پشتیبانِ دستگاه')}</h2>
<p>{t('The site follows your system’s light or dark appearance. Change it in the user menu. In the installed app, swipe across the middle of a chapter to move between chapters. Edge gestures remain available to iOS.','ظاهرِ سایت با حالتِ روشن یا تاریکِ دستگاه هماهنگ است؛ از فهرستِ کاربر هم می‌توانید عوضش کنید. در نسخهٔ نصب‌شده، با کشیدنِ افقی روی میانهٔ صفحهٔ فصل می‌توانید به فصلِ بعد یا قبل بروید. حرکت‌های لبهٔ صفحه برای iOS باقی می‌مانند.')}</p>
<p>{t('A second device-local copy of study data is kept in the local database. Restore it if the current study data was cleared.','نسخهٔ دیگری از داده‌های مطالعه در پایگاهِ دادهٔ محلی نگه داشته می‌شود. اگر داده‌های جاری پاک شدند، می‌توانید از آن بازیابی کنید.')}</p>
<div class="app-actions">{button('backup-restore','Restore device backup','بازیابیِ پشتیبانِ دستگاه')}<a class="app-link" href="../notes/">{t('Open notebook / export','دفترچه / برون‌بری')}</a></div>{status('backup-status')}</section>
<section class="app-card wide" aria-labelledby="device-title"><h2 id="device-title">{t('Device notebook','دفترچهٔ دستگاه')}</h2>
<p>{t('Keep a photo of your handwritten work, a voice note, or a note about where you studied. These stay on this device and are not uploaded. Device permissions are requested only when you use a control below.','عکسی از نوشتهٔ خود، یادداشتِ صوتی یا یادداشتی دربارهٔ محلِ مطالعه نگه دارید. این‌ها روی همین دستگاه می‌مانند و بارگذاری نمی‌شوند. اجازه‌های دستگاه فقط هنگامِ استفاده از دکمه‌های زیر خواسته می‌شوند.')}</p>
<label for="device-text">{t('Your note','یادداشتِ شما')}</label><textarea id="device-text" maxlength="10000"></textarea>
<div class="app-actions"><label class="file-label">{t('Take or choose a photo','گرفتن یا انتخابِ عکس')}<input id="device-photo" type="file" accept="image/*" capture="environment"></label>
{button('device-record','Record voice note','ضبطِ یادداشتِ صوتی')}{button('device-location','Add location','افزودنِ موقعیت')}{button('device-save','Save on this device','ذخیره روی همین دستگاه',True)}</div>
{status('device-status')}<ul class="app-note-list" id="device-notes"></ul></section>
</div><p class="app-help"><a href="../privacy.html">{t('Privacy and stored data','حریم خصوصی و داده‌های ذخیره‌شده')}</a></p></main>'''
