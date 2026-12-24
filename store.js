// Записи в памяти браузера. Изменение сначала сохраняется и только потом попадает в data,
// поэтому на экране всегда то, что останется после перезапуска.
import { emptyData, normalizeData } from './logic.js';

/** storage — функция: в некоторых режимах браузера ошибку даёт уже само обращение к памяти. */
export function createStore(storage, key, muscleIds) {
  let data = read() ?? emptyData();

  /** Сохранённые записи; null, если их нет или прочитать не получилось. */
  function read() {
    let text = null;
    try {
      text = storage().getItem(key);
      return text ? normalizeData(JSON.parse(text), muscleIds) : null;
    } catch {
      // Повреждённые данные откладываем, а не затираем.
      try { if (text) storage().setItem(`${key}-broken`, text); } catch { /* хранилище недоступно */ }
      return null;
    }
  }

  return {
    get data() { return data; },
    refresh() { data = read() ?? data; },
    /**
     * Меняет свежие записи из памяти, а не копию этой вкладки: иначе вкладки затирают друг друга.
     * Возвращает false, если сохранить не удалось; data тогда остаётся прежней.
     */
    change(edit) {
      const next = read() ?? structuredClone(data);
      edit(next);
      const clean = normalizeData(next, muscleIds);
      try { storage().setItem(key, JSON.stringify(clean)); } catch { return false; }
      data = clean;
      return true;
    },
  };
}
