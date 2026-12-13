/* مكتبتي — فهرس كتب شخصي، كل البيانات على الجهاز */
(function () {
    'use strict';

    var STORE_KEY = 'maktabati.v1';
    var STATUSES = [
        { id: 'own', label: 'عندي' },
        { id: 'reading', label: 'بقرأ' },
        { id: 'done', label: 'خلصت' },
        { id: 'lent', label: 'معار' },
        { id: 'borrowed', label: 'مستعار' }
    ];

    var $ = function (id) { return document.getElementById(id); };
    var state = {
        books: [],
        query: '',
        filter: 'all',
        editingId: null,
        draftStatus: 'own',
        draftRating: 0,
        storageOK: true,
        pendingImport: null
    };

    /* ---------------- helpers ---------------- */

    function newId() {
        return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }

    function todayISO() {
        var d = new Date();
        var m = String(d.getMonth() + 1);
        var day = String(d.getDate());
        return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
    }

    function isISODate(value) {
        return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    }

    function clampRating(value) {
        var n = Math.round(Number(value));
        if (!isFinite(n) || n < 0) return 0;
        if (n > 5) return 5;
        return n;
    }

    function statusLabel(id) {
        for (var i = 0; i < STATUSES.length; i++) {
            if (STATUSES[i].id === id) return STATUSES[i].label;
        }
        return STATUSES[0].label;
    }

    function isStatus(id) {
        for (var i = 0; i < STATUSES.length; i++) {
            if (STATUSES[i].id === id) return true;
        }
        return false;
    }

    /* بحث عربي: إزالة التشكيل وتوحيد الحروف المتشابهة */
    function norm(text) {
        return String(text == null ? '' : text)
            .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
            .replace(/\u0640/g, '')
            .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
            .replace(/\u0649/g, '\u064A')
            .replace(/\u0629/g, '\u0647')
            .replace(/\u0624/g, '\u0648')
            .replace(/\u0626/g, '\u064A')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }

    function countLabel(n) {
        if (n === 0) return 'مكتبتك فارغة';
        if (n === 1) return 'كتاب واحد';
        if (n === 2) return 'كتابان';
        if (n <= 10) return n + ' كتب';
        return n + ' كتاباً';
    }

    /* صيغة تُستعمل داخل الجملة بعد فعل أو حرف جر */
    function countObj(n) {
        if (n === 1) return 'كتاب واحد';
        if (n === 2) return 'كتابين';
        if (n <= 10) return n + ' كتب';
        return n + ' كتاباً';
    }

    function fmtDate(iso) {
        if (!isISODate(iso)) return '';
        var d = new Date(iso + 'T00:00:00');
        if (isNaN(d.getTime())) return iso;
        try {
            return d.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
        } catch (err) {
            return iso;
        }
    }

    function starsText(n) {
        var out = '';
        for (var i = 1; i <= 5; i++) out += i <= n ? '★' : '';
        return out;
    }

    var toastTimer = null;
    function clearToast() {
        if (toastTimer) clearTimeout(toastTimer);
        $('toast').hidden = true;
    }

    function toast(message) {
        var node = $('toast');
        node.textContent = message;
        node.hidden = false;
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { node.hidden = true; }, 2600);
    }

    /* ---------------- storage ---------------- */

    function storageAvailable() {
        try {
            var probe = '__maktabati_probe__';
            window.localStorage.setItem(probe, '1');
            window.localStorage.removeItem(probe);
            return true;
        } catch (err) {
            return false;
        }
    }

    function sanitizeBook(raw) {
        if (!raw || typeof raw !== 'object') return null;
        var title = typeof raw.title === 'string' ? raw.title.trim() : '';
        if (!title) return null;
        return {
            id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
            title: title.slice(0, 300),
            author: typeof raw.author === 'string' ? raw.author.trim().slice(0, 200) : '',
            shelf: typeof raw.shelf === 'string' ? raw.shelf.trim().slice(0, 120) : '',
            note: typeof raw.note === 'string' ? raw.note.slice(0, 2000) : '',
            status: isStatus(raw.status) ? raw.status : 'own',
            rating: clampRating(raw.rating),
            addedAt: isISODate(raw.addedAt) ? raw.addedAt : todayISO(),
            createdAt: typeof raw.createdAt === 'number' && isFinite(raw.createdAt) ? raw.createdAt : Date.now()
        };
    }

    function load() {
        if (!state.storageOK) return [];
        var raw = null;
        try {
            raw = window.localStorage.getItem(STORE_KEY);
        } catch (err) {
            state.storageOK = false;
            return [];
        }
        if (!raw) return [];
        var parsed = null;
        try {
            parsed = JSON.parse(raw);
        } catch (err) {
            console.warn('مكتبتي: البيانات المحفوظة غير مقروءة', err);
            return [];
        }
        var list = parsed && Array.isArray(parsed.books) ? parsed.books : [];
        var out = [];
        for (var i = 0; i < list.length; i++) {
            var book = sanitizeBook(list[i]);
            if (book) out.push(book);
        }
        return out;
    }

    function persist() {
        if (!state.storageOK) return false;
        var payload = { app: 'maktabati', version: 1, savedAt: new Date().toISOString(), books: state.books };
        try {
            window.localStorage.setItem(STORE_KEY, JSON.stringify(payload));
            return true;
        } catch (err) {
            state.storageOK = false;
            showStorageWarning('رفض المتصفح حفظ البيانات (قد تكون المساحة ممتلئة أو أنك في وضع التصفح الخاص). الكتب التي تضيفها لن تبقى بعد إغلاق الصفحة — صدّر نسخة احتياطية الآن.');
            return false;
        }
    }

    function showStorageWarning(message) {
        var node = $('storageWarn');
        node.textContent = message;
        node.hidden = false;
    }

    /* ---------------- rendering ---------------- */

    function visibleBooks() {
        var q = norm(state.query);
        var out = state.books.filter(function (book) {
            if (state.filter !== 'all' && book.status !== state.filter) return false;
            if (!q) return true;
            return norm(book.title).indexOf(q) !== -1 ||
                norm(book.author).indexOf(q) !== -1 ||
                norm(book.shelf).indexOf(q) !== -1;
        });
        out.sort(function (a, b) {
            if (a.addedAt !== b.addedAt) return a.addedAt < b.addedAt ? 1 : -1;
            return (b.createdAt || 0) - (a.createdAt || 0);
        });
        return out;
    }

    function renderChips() {
        var wrap = $('chips');
        wrap.textContent = '';
        var options = [{ id: 'all', label: 'الكل' }].concat(STATUSES);
        options.forEach(function (option) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'chip' + (state.filter === option.id ? ' is-on' : '');
            button.textContent = option.label;
            button.setAttribute('aria-pressed', state.filter === option.id ? 'true' : 'false');
            button.addEventListener('click', function () {
                state.filter = option.id;
                renderChips();
                renderList();
            });
            wrap.appendChild(button);
        });
    }

    function bookCard(book) {
        var li = document.createElement('li');
        li.className = 'card';
        li.setAttribute('data-id', book.id);

        var main = document.createElement('button');
        main.type = 'button';
        main.className = 'card-main';
        main.setAttribute('aria-label', 'تعديل ' + book.title);

        var top = document.createElement('div');
        top.className = 'card-top';

        var title = document.createElement('h3');
        title.className = 'title';
        title.textContent = book.title;

        var pill = document.createElement('span');
        pill.className = 'pill ' + book.status;
        pill.textContent = statusLabel(book.status);

        top.appendChild(title);
        top.appendChild(pill);
        main.appendChild(top);

        if (book.author) {
            var author = document.createElement('p');
            author.className = 'author';
            author.textContent = book.author;
            main.appendChild(author);
        }

        if (book.shelf) {
            var shelf = document.createElement('p');
            shelf.className = 'shelf';
            var shelfLabel = document.createElement('span');
            shelfLabel.className = 'shelf-label';
            shelfLabel.textContent = 'الرف:';
            shelf.appendChild(shelfLabel);
            shelf.appendChild(document.createTextNode(' ' + book.shelf));
            main.appendChild(shelf);
        }

        var meta = document.createElement('div');
        meta.className = 'meta';
        if (book.rating > 0) {
            var rate = document.createElement('span');
            rate.className = 'rate';
            rate.textContent = starsText(book.rating);
            rate.setAttribute('aria-label', 'تقييم ' + book.rating + ' من 5');
            meta.appendChild(rate);
        }
        var date = document.createElement('span');
        date.className = 'date';
        date.textContent = fmtDate(book.addedAt);
        meta.appendChild(date);
        main.appendChild(meta);

        if (book.note) {
            var note = document.createElement('p');
            note.className = 'note';
            note.textContent = book.note;
            main.appendChild(note);
        }

        main.addEventListener('click', function () { openEditor(book.id); });

        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'del';
        del.setAttribute('aria-label', 'حذف ' + book.title);
        del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 7h16"/><path d="M9.5 7V4.6h5V7"/><path d="M6.6 7l.9 12.4h9l.9-12.4"/><path d="M10.2 11v5.2M13.8 11v5.2"/></svg>';
        del.addEventListener('click', function () { askDelete(book.id); });

        li.appendChild(main);
        li.appendChild(del);
        return li;
    }

    function renderList() {
        var list = $('list');
        var empty = $('empty');
        var books = visibleBooks();
        list.textContent = '';

        if (!books.length) {
            if (!state.books.length) {
                empty.textContent = 'لا توجد كتب بعد. اضغط «+ إضافة كتاب» وابدأ بتسجيل كتبك.';
            } else {
                empty.textContent = 'لا توجد نتائج. جرّب كلمة أخرى أو غيّر التصفية.';
            }
            empty.hidden = false;
        } else {
            empty.hidden = true;
            var frag = document.createDocumentFragment();
            books.forEach(function (book) { frag.appendChild(bookCard(book)); });
            list.appendChild(frag);
        }

        var total = state.books.length;
        var shown = books.length;
        var label = countLabel(total);
        if (total && shown !== total) label += ' · المعروض ' + shown;
        $('count').textContent = label;
    }

    function render() {
        renderChips();
        renderList();
    }

    /* ---------------- editor ---------------- */

    function buildSegments() {
        var wrap = $('fStatus');
        wrap.textContent = '';
        STATUSES.forEach(function (status) {
            var button = document.createElement('button');
            button.type = 'button';
            button.textContent = status.label;
            button.className = state.draftStatus === status.id ? 'is-on' : '';
            button.setAttribute('aria-pressed', state.draftStatus === status.id ? 'true' : 'false');
            button.addEventListener('click', function () {
                state.draftStatus = status.id;
                buildSegments();
            });
            wrap.appendChild(button);
        });
    }

    function buildStars() {
        var wrap = $('fStars');
        wrap.textContent = '';
        for (var i = 1; i <= 5; i++) {
            (function (value) {
                var button = document.createElement('button');
                button.type = 'button';
                button.textContent = '★';
                button.className = value <= state.draftRating ? 'is-on' : '';
                button.setAttribute('aria-label', value + ' من 5');
                button.setAttribute('aria-pressed', value <= state.draftRating ? 'true' : 'false');
                button.addEventListener('click', function () {
                    state.draftRating = state.draftRating === value ? 0 : value;
                    buildStars();
                });
                wrap.appendChild(button);
            })(i);
        }
    }

    function openEditor(id) {
        clearToast();
        var book = null;
        if (id) {
            for (var i = 0; i < state.books.length; i++) {
                if (state.books[i].id === id) { book = state.books[i]; break; }
            }
        }
        state.editingId = book ? book.id : null;
        state.draftStatus = book ? book.status : 'own';
        state.draftRating = book ? book.rating : 0;

        $('formTitle').textContent = book ? 'تعديل الكتاب' : 'كتاب جديد';
        $('saveBtn').textContent = book ? 'حفظ التعديل' : 'حفظ';
        $('fTitle').value = book ? book.title : '';
        $('fAuthor').value = book ? book.author : '';
        $('fShelf').value = book ? book.shelf : '';
        $('fNote').value = book ? book.note : '';
        $('fDate').value = book ? book.addedAt : todayISO();
        $('formErr').hidden = true;
        buildSegments();
        buildStars();

        $('sheet').hidden = false;
        document.body.style.overflow = 'hidden';
        setTimeout(function () { $('fTitle').focus(); }, 60);
    }

    function closeEditor() {
        $('sheet').hidden = true;
        document.body.style.overflow = '';
        state.editingId = null;
    }

    function saveEditor(event) {
        event.preventDefault();
        var title = $('fTitle').value.trim();
        var err = $('formErr');
        if (!title) {
            err.textContent = 'اكتب عنوان الكتاب أولاً.';
            err.hidden = false;
            $('fTitle').focus();
            return;
        }
        var date = $('fDate').value;
        var data = {
            title: title,
            author: $('fAuthor').value.trim(),
            shelf: $('fShelf').value.trim(),
            note: $('fNote').value,
            status: state.draftStatus,
            rating: state.draftRating,
            addedAt: isISODate(date) ? date : todayISO()
        };

        if (state.editingId) {
            for (var i = 0; i < state.books.length; i++) {
                if (state.books[i].id === state.editingId) {
                    var existing = state.books[i];
                    existing.title = data.title.slice(0, 300);
                    existing.author = data.author.slice(0, 200);
                    existing.shelf = data.shelf.slice(0, 120);
                    existing.note = data.note.slice(0, 2000);
                    existing.status = data.status;
                    existing.rating = data.rating;
                    existing.addedAt = data.addedAt;
                    break;
                }
            }
        } else {
            state.books.push({
                id: newId(),
                title: data.title.slice(0, 300),
                author: data.author.slice(0, 200),
                shelf: data.shelf.slice(0, 120),
                note: data.note.slice(0, 2000),
                status: data.status,
                rating: data.rating,
                addedAt: data.addedAt,
                createdAt: Date.now()
            });
        }

        var wasNew = !state.editingId;
        var saved = persist();
        closeEditor();
        if (wasNew) {
            state.query = '';
            state.filter = 'all';
            $('search').value = '';
        }
        render();
        toast(saved ? (wasNew ? 'تمت إضافة الكتاب' : 'تم حفظ التعديل') : 'أُضيف الكتاب، لكنه لم يُحفظ على الجهاز');
    }

    /* ---------------- delete ---------------- */

    function askDelete(id) {
        var book = null;
        for (var i = 0; i < state.books.length; i++) {
            if (state.books[i].id === id) { book = state.books[i]; break; }
        }
        if (!book) return;
        openDialog({
            title: 'حذف الكتاب؟',
            text: '«' + book.title + '» سيُحذف من المكتبة.',
            actions: [
                { label: 'حذف', cls: 'btn danger', onClick: function () { doDelete(book.id); } },
                { label: 'إلغاء', cls: 'btn', onClick: closeDialog }
            ]
        });
    }

    function doDelete(id) {
        state.books = state.books.filter(function (book) { return book.id !== id; });
        persist();
        closeDialog();
        render();
        toast('تم حذف الكتاب');
    }

    /* ---------------- dialog ---------------- */

    function openDialog(options) {
        clearToast();
        $('dlgTitle').textContent = options.title;
        $('dlgText').textContent = options.text || '';
        var wrap = $('dlgActions');
        wrap.textContent = '';
        options.actions.forEach(function (action) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = action.cls || 'btn';
            button.textContent = action.label;
            button.addEventListener('click', action.onClick);
            wrap.appendChild(button);
        });
        $('dialog').hidden = false;
        document.body.style.overflow = 'hidden';
    }

    function closeDialog() {
        $('dialog').hidden = true;
        document.body.style.overflow = $('sheet').hidden ? '' : 'hidden';
        state.pendingImport = null;
    }

    /* ---------------- export / import ---------------- */

    function exportLibrary() {
        var payload = {
            app: 'maktabati',
            version: 1,
            exportedAt: new Date().toISOString(),
            books: state.books
        };
        var json = JSON.stringify(payload, null, 2);
        var name = 'maktabati-' + todayISO() + '.json';
        try {
            var blob = new Blob([json], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var link = document.createElement('a');
            link.href = url;
            link.download = name;
            link.rel = 'noopener';
            document.body.appendChild(link);
            link.click();
            setTimeout(function () {
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
            }, 4000);
            var msg = $('backupMsg');
            msg.textContent = 'تم تصدير ' + countObj(state.books.length) + ' في ملف ' + name + '.';
            msg.hidden = false;
            toast('تم تصدير النسخة الاحتياطية');
        } catch (err) {
            var msg2 = $('backupMsg');
            msg2.textContent = 'تعذّر إنشاء الملف في هذا المتصفح. جرّب فتح الصفحة في Chrome أو Safari.';
            msg2.hidden = false;
        }
    }

    function readImport(file) {
        var msg = $('backupMsg');
        var reader = new FileReader();
        reader.onerror = function () {
            msg.textContent = 'تعذّرت قراءة الملف.';
            msg.hidden = false;
        };
        reader.onload = function () {
            var parsed = null;
            try {
                parsed = JSON.parse(String(reader.result));
            } catch (err) {
                msg.textContent = 'الملف ليس بصيغة JSON صحيحة.';
                msg.hidden = false;
                return;
            }
            var list = parsed && Array.isArray(parsed.books) ? parsed.books : (Array.isArray(parsed) ? parsed : null);
            if (!list) {
                msg.textContent = 'هذا الملف ليس نسخة احتياطية من مكتبتي.';
                msg.hidden = false;
                return;
            }
            var clean = [];
            for (var i = 0; i < list.length; i++) {
                var book = sanitizeBook(list[i]);
                if (book) clean.push(book);
            }
            if (!clean.length) {
                msg.textContent = 'لا يحتوي الملف على كتب صالحة.';
                msg.hidden = false;
                return;
            }
            state.pendingImport = clean;
            openDialog({
                title: 'استيراد المكتبة',
                text: 'الملف يحتوي على ' + countObj(clean.length) + '، ومكتبتك الحالية تحتوي على ' + countObj(state.books.length) + '.\n\n«استبدال الكل» يحذف مكتبتك الحالية ويستبدلها بما في الملف. «إضافة الجديدة» يُبقي كتبك ويضيف غير الموجود منها.',
                actions: [
                    { label: 'استبدال الكل', cls: 'btn danger', onClick: function () { applyImport('replace'); } },
                    { label: 'إضافة الجديدة', cls: 'btn primary', onClick: function () { applyImport('merge'); } },
                    { label: 'إلغاء', cls: 'btn', onClick: closeDialog }
                ]
            });
        };
        reader.readAsText(file);
    }

    function applyImport(mode) {
        var incoming = state.pendingImport || [];
        var added = 0;
        if (mode === 'replace') {
            added = incoming.length;
            state.books = incoming.slice();
        } else {
            var byId = {};
            var byKey = {};
            state.books.forEach(function (book) {
                byId[book.id] = true;
                byKey[norm(book.title) + '|' + norm(book.author)] = true;
            });
            incoming.forEach(function (book) {
                var key = norm(book.title) + '|' + norm(book.author);
                if (byId[book.id] || byKey[key]) return;
                if (!byId[book.id]) {
                    book.id = newId();
                }
                state.books.push(book);
                byId[book.id] = true;
                byKey[key] = true;
                added++;
            });
        }
        var saved = persist();
        closeDialog();
        render();
        var msg = $('backupMsg');
        if (mode === 'replace') {
            msg.textContent = saved ? 'تم استبدال المكتبة، وأصبحت تحتوي على ' + countObj(state.books.length) + '.' : 'تم الاستيراد في الذاكرة فقط، ولم يُحفظ على الجهاز.';
        } else {
            msg.textContent = saved ? 'تمت إضافة ' + countObj(added) + ' من الملف.' : 'تم الاستيراد في الذاكرة فقط، ولم يُحفظ على الجهاز.';
        }
        msg.hidden = false;
        toast(mode === 'replace' ? 'تم استبدال المكتبة' : 'تم الاستيراد');
    }

    /* ---------------- wiring ---------------- */

    function bind() {
        $('openAdd').addEventListener('click', function () { openEditor(null); });
        $('form').addEventListener('submit', saveEditor);
        $('search').addEventListener('input', function (event) {
            state.query = event.target.value;
            renderList();
        });
        $('exportBtn').addEventListener('click', exportLibrary);
        $('importBtn').addEventListener('click', function () { $('importFile').click(); });
        $('importFile').addEventListener('change', function (event) {
            var file = event.target.files && event.target.files[0];
            if (file) readImport(file);
            event.target.value = '';
        });

        Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (node) {
            node.addEventListener('click', closeEditor);
        });
        var backdrop = document.querySelector('#dialog [data-dlg]');
        if (backdrop) backdrop.addEventListener('click', closeDialog);

        document.addEventListener('keydown', function (event) {
            if (event.key !== 'Escape') return;
            if (!$('dialog').hidden) { closeDialog(); return; }
            if (!$('sheet').hidden) closeEditor();
        });
    }

    function init() {
        state.storageOK = storageAvailable();
        state.books = load();
        if (!state.storageOK) {
            showStorageWarning('هذا المتصفح لا يسمح بتخزين البيانات على الجهاز، أو أن التخزين معطّل (وضع التصفح الخاص مثلاً). الكتب التي تضيفها ستبقى حتى إغلاق الصفحة فقط — استخدم «تصدير المكتبة» لحفظها في ملف.');
        }
        bind();
        render();
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', function () {
                navigator.serviceWorker.register('./sw.js').catch(function () {});
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
