import type { Messages } from '../merge.js';

/**
 * Her kök panel sayfasının çevresindeki kabuk: PLATFORM şeridi, yan menü (`nav.*`), hesap menüsü,
 * boş sayfa iskeletleri ve gerekçe penceresi (tm 389.6).
 */
export const shell: Messages = {
  'shell.strip.label': 'PLATFORM · {region}',
  'shell.strip.labelUnknown': 'PLATFORM',
  'shell.narrow.notice':
    'Bu panel en az 1280 piksel genişliğindeki ekranlar için tasarlandı. Bazı sayfalar sığmayabilir.',
  'shell.skipToContent': 'İçeriğe geç',
  'shell.nav.label': 'Ana menü',
  'shell.account.label': 'Hesap',
  'shell.account.signedInAs': '{email} olarak giriş yapıldı',
  'shell.account.signOut': 'Çıkış yap',
  'shell.account.menu': 'Hesabım',
  'shell.account.twoFactor.label': 'İki adımlı doğrulama',
  'shell.account.twoFactor.title': 'İki adımlı doğrulama',
  'shell.account.twoFactor.offBody':
    'Kapalı: yalnızca parolanızla giriş yapıyorsunuz. Doğrulayıcı kodu isteyen işlemler — tam destek oturumu, operatör değişiklikleri, yeni kurtarma kodları — siz açana kadar kapalı kalır.',
  'shell.account.twoFactor.onBody':
    '{date} tarihinden beri açık: girişte paroladan sonra doğrulayıcı uygulamanızdaki kod istenir.',
  'shell.account.twoFactor.onBodyUndated':
    'Açık: girişte paroladan sonra doğrulayıcı uygulamanızdaki kod istenir.',
  'shell.account.twoFactor.turnOn': 'Doğrulamayı aç',
  'shell.account.twoFactor.turnOff': 'Doğrulamayı kapat',
  'shell.account.twoFactor.offWarning':
    'Kapatınca diğer tüm oturumlarınız sonlanır. Sonraki girişten itibaren yalnızca parolanız yeterli olur.',
  'shell.account.twoFactor.password': 'Parola',
  'shell.account.twoFactor.invalid': 'Parola ya da kod eşleşmedi.',
  'shell.account.twoFactor.turnedOff': 'İki adımlı doğrulama kapatıldı.',
  'shell.account.recovery.label': 'Kurtarma kodlarını yenile',
  'shell.account.recovery.title': 'Kurtarma kodlarını yenile',
  'shell.account.recovery.body':
    'Elinizdeki kodların yerini on yeni tek kullanımlık kod alır; eskileri çalışmaz. Yeni liste hemen ardından bir kez gösterilir.',
  'shell.account.recovery.remaining': 'Kullanılmamış kurtarma kodu: {count}',
  'shell.account.recovery.confirm': 'Kodları yenile',
  'shell.account.sessions.label': 'Oturumlarım',
  'shell.account.sessions.title': 'Oturumlarım',
  'shell.account.sessions.body': 'Şu anda bu panelde oturum açtığınız her yer.',
  'shell.account.sessions.loading': 'Yükleniyor…',
  'shell.account.sessions.loadError': 'Oturumlarınız yüklenemedi',
  'shell.account.sessions.empty': 'Açık oturum yok.',
  'shell.account.sessions.col.started': 'Başlangıç',
  'shell.account.sessions.col.lastSeen': 'Son kullanım',
  'shell.account.sessions.col.ip': 'Adres',
  'shell.account.sessions.col.browser': 'Tarayıcı',
  'shell.account.sessions.current': 'Bu oturum',
  'shell.account.sessions.endOthers': 'Diğer tüm oturumları kapat',
  'shell.account.sessions.ended': 'Sonlanan diğer oturum: {count}.',
  'shell.account.sessions.close': 'Kapat',
  'shell.account.language': 'Dil',
  'shell.account.theme': 'Tema',
  'shell.account.theme.light': 'Açık',
  'shell.account.theme.dark': 'Koyu',
  'shell.role.superadmin': 'Süper yönetici',
  'shell.role.support': 'Destek',
  'shell.role.billing': 'Faturalama',
  'shell.role.readonly': 'Salt okunur',

  'nav.dashboard': 'Panel',
  'nav.workspaces': 'Çalışma alanları',
  'nav.accounts': 'Hesaplar',
  'nav.billing': 'Faturalama',
  'nav.usage': 'Kullanım',
  'nav.settings': 'Ayarlar',
  'nav.ai': 'Yapay zekâ',
  'nav.operations': 'Operasyonlar',
  'nav.audit': 'Denetim',
  'nav.security': 'Güvenlik',
  'nav.admins': 'Yöneticiler',
  'nav.support': 'Destek',

  'shell.pages.empty.title': 'Burada henüz bir şey yok',
  'shell.pages.empty.description':
    'Bu sayfa şimdilik bir yer tutucu. İçeriğini onu kuran görevler buraya ekleyecek.',
  'shell.pages.dashboard.description': 'Platformun sağlığı, kayıtlar ve temel göstergeler.',
  'shell.pages.workspaces.description': 'Bu kurulumdaki tüm çalışma alanları.',
  'shell.pages.accounts.description': 'Kişiler, giriş durumları ve oturumları.',
  'shell.pages.billing.description': 'Planlar, abonelikler, faturalar ve ödeme kuyrukları.',
  'shell.pages.usage.description': 'Platform genelinde ve çalışma alanı başına tüketim.',
  'shell.pages.settings.description': 'Kayıt, deneme, duyurular ve bakım.',
  'shell.pages.ai.description': 'Sağlayıcılar, modeller, anahtarlar, tavanlar ve kataloglar.',
  'shell.pages.operations.description': 'Zamanlayıcı, webhook’lar, bölümler ve arka plan işleri.',
  'shell.pages.audit.description': 'Her operatör işleminin imzalı kaydı.',
  'shell.pages.security.description':
    'Engel listesi, başarısız girişler ve kötüye kullanım sayaçları.',
  'shell.pages.admins.description': 'Operatörler, rolleri ve davetleri.',
  'shell.pages.support.description': 'Bir çalışma alanını bulun ve sahibi olarak girin.',

  'shell.forbidden.title': 'Bu sayfaya erişiminiz yok',
  'shell.forbidden.description':
    'Rolünüz ({role}) bunu içermiyor. Erişim gerekiyorsa bir süper yöneticiye başvurun.',
  'shell.forbidden.serverDescription':
    'Sunucu bu isteği rolünüz için reddetti. Erişim gerekiyorsa bir süper yöneticiye başvurun.',
  'shell.forbidden.back': 'Panele dön',

  'shell.notFound.title': 'Sayfa bulunamadı',
  'shell.notFound.description': 'Bu adreste bir sayfa yok.',
  'shell.notFound.back': 'Panele dön',

  'shell.reason.label': 'Gerekçe',
  'shell.reason.hint': 'Zorunlu, 3 ile 500 karakter. Platform denetim kaydına yazılır.',
  'shell.reason.totpLabel': 'Doğrulayıcı kodu',
  'shell.reason.totpHint': 'Bu işlem yeni bir altı haneli kod ister.',
  'shell.reason.confirm': 'Onayla',
  'shell.reason.totpInvalid': 'Bu kod çalışmadı. Kodu ve cihazınızın saatini kontrol edin.',
};
