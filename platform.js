// Чем приложение из App Store и Google Play отличается от сайта: память, отправка файла, кнопка «Назад».
const plugins = globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins : null;
export const isApp = plugins !== null;

/**
 * Память для createStore. На сайте это localStorage, но в приложении система может его очистить.
 * Поэтому там записи лежат в Preferences: читаем один раз при запуске, дальше сохраняем каждое изменение.
 */
export async function openStorage(key, onError) {
  if (!isApp) return () => localStorage;
  const values = new Map();
  try {
    const { value } = await plugins.Preferences.get({ key });
    if (value) values.set(key, value);
  } catch {
    // Прочитать не вышло: запрещаем запись, чтобы пустой экран не затёр настоящие записи.
    return () => { throw new Error('Память недоступна'); };
  }
  return () => ({
    getItem: (k) => values.get(k) ?? null,
    setItem(k, value) {
      values.set(k, value);
      plugins.Preferences.set({ key: k, value }).catch(onError);
    },
  });
}

/** Отдаёт файл пользователю: «Поделиться» на телефоне, обычная загрузка на компьютере. false, если пользователь передумал. */
export async function shareFile(name, text) {
  if (isApp) {
    const { uri } = await plugins.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    try { await plugins.Share.share({ files: [uri] }); return true; }
    catch (e) { if (/cancel/i.test(e.message)) return false; throw e; }
  }
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}

/** Кнопка «Назад» на Android. goBack возвращает false, когда возвращаться некуда: тогда сворачиваем. */
export function onBackButton(goBack) {
  plugins?.App.addListener('backButton', () => { if (!goBack()) plugins.App.minimizeApp(); });
}
