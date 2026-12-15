/* مكتبتي — فهرس كتب شخصي، كل البيانات على الجهاز */
(function () {
    'use strict';

    var STORE_KEY = 'maktabati.v1';
    var BROKEN_KEY = 'maktabati.v1.broken';
    var SNAP_KEY = 'maktabati.snapshots';
    var PREFS_KEY = 'maktabati.prefs.v1';
    var SNAP_MAX = 3;
    var SCHEMA = 2;
    var STATUSES = [
        { id: 'own', label: 'عندي' },
        { id: 'reading', label: 'بقرأ' },
        { id: 'done', label: 'خلصت' },
        { id: 'lent', label: 'معار' },
        { id: 'borrowed', label: 'مستعار' }
    ];

    /* ترتيب القائمة: الأحدث أولاً أو أبجدياً بالعنوان */
    var SORTS = [
        { id: 'recent', label: 'الأحدث' },
        { id: 'title', label: 'أبجدي' }
    ];
    var NO_AUTHOR = 'بلا مؤلف';

    /* الصفحتان داخل التطبيق: الكتب والمؤلفون */
    var VIEWS = [
        { id: 'books', label: 'الكتب' },
        { id: 'authors', label: 'المؤلفون' }
    ];

    var $ = function (id) { return document.getElementById(id); };
    var state = {
        books: [],
        query: '',
        filter: 'all',
        sort: 'recent',
        view: 'books',
        authorFrom: 'books',
        authorKey: null,
        authorLabel: '',
        editingId: null,
        draftStatus: 'own',
        draftRating: 0,
        storageOK: true,
        pendingImport: null
    };
    var lastFocus = null;
    var searchTimer = null;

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

    function clean(value, max) {
        return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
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

    function searchTokens(query) {
        var q = norm(query);
        return q ? q.split(' ').filter(Boolean) : [];
    }

    /* صيغة تُستعمل وحدها (في سطر العدّ) */
    function countLabel(n) {
        if (n === 0) return 'مكتبتك فارغة';
        if (n === 1) return 'كتاب واحد';
        if (n === 2) return 'كتابان';
        if (n <= 10) return n + ' كتب';
        return n + ' كتاباً';
    }

    function authorCountLabel(n) {
        if (n === 0) return 'لا مؤلفين بعد';
        if (n === 1) return 'مؤلف واحد';
        if (n === 2) return 'مؤلفان';
        if (n <= 10) return n + ' مؤلفين';
        return n + ' مؤلفاً';
    }

    /* صيغة تُستعمل داخل الجملة بعد فعل أو حرف جر */
    function countObj(n) {
        if (n === 0) return 'لا كتب';
        if (n === 1) return 'كتاب واحد';
        if (n === 2) return 'كتابين';
        if (n <= 10) return n + ' كتب';
        return n + ' كتاباً';
    }

    /* صيغة تُستعمل مع كلمة «سطر» */
    function lineLabel(n) {
        if (n === 1) return 'سطر واحد';
        if (n === 2) return 'سطران';
        if (n <= 10) return n + ' سطور';
        return n + ' سطراً';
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

    function toast(message, action) {
        var node = $('toast');
        node.textContent = '';
        node.className = action ? 'toast has-action' : 'toast';
        var text = document.createElement('span');
        text.textContent = message;
        node.appendChild(text);
        if (action) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'undo';
            button.textContent = action.label;
            button.setAttribute('aria-label', action.ariaLabel || action.label);
            button.addEventListener('click', function () {
                clearToast();
                action.onClick();
            });
            node.appendChild(button);
        }
        node.hidden = false;
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { node.hidden = true; }, action ? 6000 : 2600);
    }

    /* ---------------- storage ---------------- */

    /* تفضيلات العرض (الترتيب) محفوظة على الجهاز، منفصلة عن المكتبة نفسها */
    function loadPrefs() {
        try {
            var raw = window.localStorage.getItem(PREFS_KEY);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch (err) {
            return null;
        }
    }

    function savePrefs() {
        try {
            window.localStorage.setItem(PREFS_KEY, JSON.stringify({ sort: state.sort }));
        } catch (err) { /* لا مساحة أو تخزين ممنوع: يبقى الاختيار في هذه الجلسة */ }
    }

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
        var title = clean(raw.title, 300);
        if (!title) return null;
        return {
            id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : newId(),
            title: title,
            author: clean(raw.author, 200),
            shelf: clean(raw.shelf, 120),
            person: clean(raw.person, 120),
            note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 2000) : '',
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
            /* لا نمحو بيانات غير مقروءة: نحتفظ بنسخة منها قبل أي حفظ جديد */
            try {
                window.localStorage.setItem(BROKEN_KEY, raw);
            } catch (e2) { /* لا مساحة، لا شيء نفعله */ }
            showStorageWarning('البيانات المحفوظة على هذا الجهاز غير مقروءة، فلم تُعرض مكتبتك. لم يُحذف شيء: النسخة الأصلية باقية في المتصفح باسم ' + BROKEN_KEY + '. إن كانت لديك نسخة احتياطية فاستوردها من الأسفل.');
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
        var payload = { app: 'maktabati', version: SCHEMA, savedAt: new Date().toISOString(), books: state.books };
        try {
            window.localStorage.setItem(STORE_KEY, JSON.stringify(payload));
            return true;
        } catch (err) {
            state.storageOK = false;
            showStorageWarning('رفض المتصفح حفظ البيانات (قد تكون المساحة ممتلئة أو أنك في وضع التصفح الخاص). الكتب التي تضيفها لن تبقى بعد إغلاق الصفحة، فصدّر نسخة احتياطية الآن.');
            return false;
        }
    }

    function showStorageWarning(message) {
        var node = $('storageWarn');
        node.textContent = message;
        node.hidden = false;
    }

    /* ---------------- rendering ---------------- */

    function byNewest(a, b) {
        if (a.addedAt !== b.addedAt) return a.addedAt < b.addedAt ? 1 : -1;
        return (b.createdAt || 0) - (a.createdAt || 0);
    }

    /* ترتيب عربي: يتجاهل التشكيل وفروق الألف والهاء والتاء المربوطة */
    var collator = null;
    try {
        collator = new Intl.Collator('ar', { sensitivity: 'base', numeric: true });
    } catch (err) {
        collator = null;
    }

    function byTitle(a, b) {
        var order = compareText(norm(a.title), norm(b.title));
        if (order) return order;
        return byNewest(a, b);
    }

    function compareText(left, right) {
        if (left === right) return 0;
        if (collator) {
            var order = collator.compare(left, right);
            if (order) return order;
        }
        return left < right ? -1 : 1;
    }

    function sortBooks(list) {
        list.sort(state.sort === 'title' ? byTitle : byNewest);
        return list;
    }

    function visibleBooks() {
        var tokens = searchTokens(state.query);
        var out = state.books.filter(function (book) {
            if (state.filter !== 'all' && book.status !== state.filter) return false;
            if (state.authorKey !== null && norm(book.author) !== state.authorKey) return false;
            if (!tokens.length) return true;
            var hay = norm(book.title) + ' ' + norm(book.author) + ' ' + norm(book.shelf) + ' ' + norm(book.person);
            for (var i = 0; i < tokens.length; i++) {
                if (hay.indexOf(tokens[i]) === -1) return false;
            }
            return true;
        });
        return sortBooks(out);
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
                renderList(false);
            });
            wrap.appendChild(button);
        });
    }

    function detailLine(className, label, value) {
        var line = document.createElement('p');
        line.className = 'detail ' + className;
        var name = document.createElement('span');
        name.className = 'detail-label';
        name.textContent = label;
        line.appendChild(name);
        line.appendChild(document.createTextNode(' ' + value));
        return line;
    }

    function personLabel(status) {
        if (status === 'borrowed') return 'مِن:';
        if (status === 'lent') return 'إلى:';
        return 'الشخص:';
    }

    function bookCard(book) {
        var li = document.createElement('li');
        li.className = 'card';
        li.setAttribute('data-id', book.id);

        var main = document.createElement('div');
        main.className = 'card-main';
        main.setAttribute('role', 'button');
        main.setAttribute('tabindex', '0');
        main.setAttribute('aria-label', 'تعديل ' + book.title);

        var top = document.createElement('div');
        top.className = 'card-top';

        var title = document.createElement('h3');
        title.className = 'title';
        title.textContent = book.title;

        var pill = document.createElement('span');
        pill.className = 'pill ' + book.status;
        pill.textContent = statusLabel(book.status);

        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'del';
        del.setAttribute('aria-label', 'حذف ' + book.title);
        del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 7h16"/><path d="M9.5 7V4.6h5V7"/><path d="M6.6 7l.9 12.4h9l.9-12.4"/><path d="M10.2 11v5.2M13.8 11v5.2"/></svg>';
        del.addEventListener('click', function (event) {
            event.stopPropagation();
            askDelete(book.id);
        });
        del.addEventListener('keydown', function (event) { event.stopPropagation(); });

        top.appendChild(title);
        top.appendChild(pill);
        top.appendChild(del);
        main.appendChild(top);

        var author = document.createElement('button');
        author.type = 'button';
        author.className = 'author' + (book.author ? '' : ' is-none');
        author.textContent = book.author || NO_AUTHOR;
        author.setAttribute('aria-label', book.author ? 'عرض كتب ' + book.author : 'عرض الكتب بلا مؤلف');
        author.addEventListener('click', function (event) {
            event.stopPropagation();
            showAuthor(norm(book.author), book.author);
        });
        author.addEventListener('keydown', function (event) { event.stopPropagation(); });
        main.appendChild(author);

        if (book.shelf) main.appendChild(detailLine('shelf', 'الرف:', book.shelf));
        if (book.person) main.appendChild(detailLine('person', personLabel(book.status), book.person));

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
        main.addEventListener('keydown', function (event) {
            if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
                event.preventDefault();
                openEditor(book.id);
            }
        });

        li.appendChild(main);
        return li;
    }

    var cardsById = {};

    function buildCards() {
        var list = $('list');
        list.textContent = '';
        cardsById = {};
        var frag = document.createDocumentFragment();
        sortBooks(state.books.slice()).forEach(function (book) {
            var node = bookCard(book);
            cardsById[book.id] = node;
            frag.appendChild(node);
        });
        list.appendChild(frag);
    }

    function renderList(rebuild) {
        var empty = $('empty');
        var emptyText = $('emptyText');
        var books = visibleBooks();
        var visible = {};
        books.forEach(function (book) { visible[book.id] = true; });

        if (rebuild || Object.keys(cardsById).length !== state.books.length) {
            buildCards();
        }
        Object.keys(cardsById).forEach(function (id) {
            cardsById[id].hidden = !visible[id];
        });

        if (!books.length) {
            if (!state.books.length) {
                emptyText.textContent = 'لا توجد كتب بعد. اضغط «+ إضافة كتاب» وابدأ بتسجيل كتبك.';
            } else if (state.query.trim()) {
                emptyText.textContent = 'لا توجد نتائج مطابقة لبحثك.';
            } else if (state.authorKey !== null) {
                emptyText.textContent = 'لا توجد كتب مطابقة في هذا العرض. اضغط «رجوع» لعرض كل الكتب.';
            } else {
                emptyText.textContent = 'لا كتب في «' + statusLabel(state.filter) + '» بعد.';
            }
            empty.hidden = false;
        } else {
            empty.hidden = true;
        }

        var total = state.books.length;
        var shown = books.length;
        var label = countLabel(total);
        if (total && shown !== total) label += ' · المعروض ' + shown;
        $('count').textContent = label;
    }

    function renderViewBar() {
        var wrap = $('sortSeg');
        wrap.textContent = '';
        SORTS.forEach(function (option) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = state.sort === option.id ? 'is-on' : '';
            button.textContent = option.label;
            button.setAttribute('aria-pressed', state.sort === option.id ? 'true' : 'false');
            button.addEventListener('click', function () {
                if (state.sort === option.id) return;
                state.sort = option.id;
                savePrefs();
                renderViewBar();
                renderList(true);
                toast('الترتيب: ' + option.label);
            });
            wrap.appendChild(button);
        });

        var bar = $('authorBar');
        if (state.authorKey === null) {
            bar.hidden = true;
            return;
        }
        bar.hidden = false;
        $('authorBarText').textContent = state.authorKey ? 'كتب ' + state.authorLabel : 'كتب بلا مؤلف';
    }

    /* ---------------- صفحة المؤلفين ---------------- */

    function authorGroups() {
        var map = {};
        var order = [];
        state.books.forEach(function (book) {
            var key = norm(book.author);
            if (!map[key]) {
                map[key] = { key: key, label: book.author || NO_AUTHOR, count: 0 };
                order.push(key);
            }
            map[key].count++;
        });
        var named = [];
        var unnamed = [];
        order.forEach(function (key) {
            if (key === '') unnamed.push(map[key]);
            else named.push(map[key]);
        });
        named.sort(function (a, b) { return compareText(norm(a.label), norm(b.label)); });
        /* الكتب بلا مؤلف في مدخل واحد في آخر القائمة */
        return named.concat(unnamed);
    }

    function renderAuthors() {
        var wrap = $('authorsList');
        wrap.textContent = '';
        var groups = authorGroups();
        var frag = document.createDocumentFragment();
        groups.forEach(function (group) {
            var li = document.createElement('li');
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'author-btn' + (group.key ? '' : ' is-none');
            button.setAttribute('aria-label', (group.key ? 'كتب ' + group.label : 'الكتب بلا مؤلف') + '، ' + countObj(group.count));

            var name = document.createElement('span');
            name.className = 'author-name';
            name.textContent = group.label;

            var count = document.createElement('span');
            count.className = 'author-count';
            count.textContent = countLabel(group.count);

            button.appendChild(name);
            button.appendChild(count);
            button.addEventListener('click', function () { showAuthor(group.key, group.label); });
            li.appendChild(button);
            frag.appendChild(li);
        });
        wrap.appendChild(frag);

        var empty = $('authorsEmpty');
        if (groups.length) {
            empty.hidden = true;
        } else {
            empty.hidden = false;
            $('authorsEmptyText').textContent = 'لا توجد كتب بعد، فلا مؤلفين. اضغط «+ إضافة كتاب» وابدأ بتسجيل كتبك.';
        }
        $('count').textContent = authorCountLabel(groups.length);
    }

    function renderViewSwitch() {
        var wrap = $('viewSwitch');
        wrap.textContent = '';
        VIEWS.forEach(function (view) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = state.view === view.id ? 'is-on' : '';
            button.textContent = view.label;
            button.setAttribute('aria-pressed', state.view === view.id ? 'true' : 'false');
            button.addEventListener('click', function () { setView(view.id); });
            wrap.appendChild(button);
        });
    }

    function applyView() {
        var books = state.view === 'books';
        $('booksView').hidden = !books;
        $('authorsView').hidden = books;
    }

    function setView(view) {
        if (state.view === view) return;
        state.view = view;
        /* التنقل بين الصفحتين يبدأ من المكتبة كاملة، بلا تصفية مؤلف */
        state.authorKey = null;
        state.authorLabel = '';
        state.authorFrom = 'books';
        renderViewSwitch();
        renderViewBar();
        applyView();
        if (view === 'authors') renderAuthors();
        else renderList(false);
        window.scrollTo(0, 0);
    }

    function showAuthor(key, label) {
        state.authorFrom = state.view;
        state.authorKey = key;
        state.authorLabel = label || '';
        state.view = 'books';
        renderViewSwitch();
        renderViewBar();
        applyView();
        renderList(false);
        window.scrollTo(0, 0);
        var back = $('authorBack');
        if (back) {
            try { back.focus({ preventScroll: true }); } catch (err) { back.focus(); }
        }
    }

    function clearAuthor() {
        var from = state.authorFrom;
        state.authorKey = null;
        state.authorLabel = '';
        state.authorFrom = 'books';
        if (from === 'authors') state.view = 'authors';
        renderViewSwitch();
        renderViewBar();
        applyView();
        if (state.view === 'authors') renderAuthors();
        else renderList(false);
    }

    function render() {
        renderChips();
        renderViewBar();
        renderViewSwitch();
        applyView();
        if (state.view === 'authors') renderAuthors();
        else renderList(true);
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
                button.textContent = value <= state.draftRating ? '★' : '☆';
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

    function showSheet(node) {
        node.hidden = false;
        void node.offsetHeight;
        requestAnimationFrame(function () { node.classList.add('is-open'); });
    }

    function hideSheet(node, done) {
        node.classList.remove('is-open');
        var panel = node.querySelector('.sheet-panel');
        var finished = false;
        function finish() {
            if (finished) return;
            finished = true;
            node.hidden = true;
            if (panel) panel.removeEventListener('transitionend', onEnd);
            if (done) done();
        }
        function onEnd(event) {
            if (event.target === panel && event.propertyName === 'transform') finish();
        }
        if (panel) panel.addEventListener('transitionend', onEnd);
        setTimeout(finish, 420);
    }

    function setInert(on) {
        var main = document.querySelector('main.app');
        if (main && 'inert' in main) main.inert = on;
    }

    function openEditor(id) {
        clearToast();
        lastFocus = document.activeElement;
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
        $('fPerson').value = book ? book.person : '';
        $('fNote').value = book ? book.note : '';
        $('fDate').value = book ? book.addedAt : todayISO();
        $('formErr').hidden = true;
        buildSegments();
        buildStars();

        showSheet($('sheet'));
        setInert(true);
        document.body.style.overflow = 'hidden';
        setTimeout(function () { $('fTitle').focus(); }, 90);
    }

    function closeEditor() {
        setInert(false);
        document.body.style.overflow = '';
        state.editingId = null;
        var target = lastFocus && lastFocus !== document.body && document.contains(lastFocus) ? lastFocus : $('openAdd');
        lastFocus = null;
        hideSheet($('sheet'), function () {
            if (target && target.focus) {
                try { target.focus(); } catch (err) { /* لا شيء */ }
            }
        });
    }

    function saveEditor(event) {
        event.preventDefault();
        var title = clean($('fTitle').value, 300);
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
            author: clean($('fAuthor').value, 200),
            shelf: clean($('fShelf').value, 120),
            person: clean($('fPerson').value, 120),
            note: $('fNote').value.trim().slice(0, 2000),
            status: state.draftStatus,
            rating: state.draftRating,
            addedAt: isISODate(date) ? date : todayISO()
        };

        if (state.editingId) {
            for (var i = 0; i < state.books.length; i++) {
                if (state.books[i].id === state.editingId) {
                    var existing = state.books[i];
                    existing.title = data.title;
                    existing.author = data.author;
                    existing.shelf = data.shelf;
                    existing.person = data.person;
                    existing.note = data.note;
                    existing.status = data.status;
                    existing.rating = data.rating;
                    existing.addedAt = data.addedAt;
                    break;
                }
            }
        } else {
            state.books.push({
                id: newId(),
                title: data.title,
                author: data.author,
                shelf: data.shelf,
                person: data.person,
                note: data.note,
                status: data.status,
                rating: data.rating,
                addedAt: data.addedAt,
                createdAt: Date.now()
            });
        }

        var wasNew = !state.editingId;
        var addedId = null;
        if (wasNew) {
            var last = state.books[state.books.length - 1];
            if (last) addedId = last.id;
        }
        var saved = persist();
        closeEditor();
        if (wasNew) {
            state.query = '';
            state.filter = 'all';
            $('search').value = '';
            render();
            try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (err2) { window.scrollTo(0, 0); }
        } else {
            render();
        }
        if (addedId && cardsById[addedId]) {
            cardsById[addedId].classList.add('is-new');
        }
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
                { label: 'إلغاء', cls: 'btn', onClick: closeDialog, autofocus: true }
            ]
        });
    }

    function doDelete(id) {
        var index = -1;
        var removed = null;
        for (var i = 0; i < state.books.length; i++) {
            if (state.books[i].id === id) { index = i; removed = state.books[i]; break; }
        }
        if (!removed) return;
        var node = cardsById[id];
        if (node) node.classList.add('is-leaving');
        state.books.splice(index, 1);
        persist();
        closeDialog();
        setTimeout(function () { render(); }, 170);
        toast('تم حذف الكتاب', {
            label: 'تراجع',
            ariaLabel: 'تراجع عن حذف الكتاب',
            onClick: function () {
                state.books.splice(Math.min(index, state.books.length), 0, removed);
                persist();
                render();
                if (cardsById[removed.id]) cardsById[removed.id].classList.add('is-new');
                toast('تم التراجع عن الحذف');
            }
        });
    }

    /* ---------------- dialog ---------------- */

    function openDialog(options) {
        clearToast();
        lastFocus = document.activeElement;
        $('dlgTitle').textContent = options.title;
        $('dlgText').textContent = options.text || '';
        var wrap = $('dlgActions');
        wrap.textContent = '';
        var focusTarget = null;
        options.actions.forEach(function (action) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = action.cls || 'btn';
            button.textContent = action.label;
            button.addEventListener('click', action.onClick);
            wrap.appendChild(button);
            if (action.autofocus) focusTarget = button;
        });
        showSheet($('dialog'));
        setInert(true);
        document.body.style.overflow = 'hidden';
        if (!focusTarget) focusTarget = wrap.lastChild;
        setTimeout(function () { if (focusTarget && focusTarget.focus) focusTarget.focus(); }, 60);
    }

    function closeDialog() {
        setInert(false);
        document.body.style.overflow = $('sheet').hidden ? '' : 'hidden';
        state.pendingImport = null;
        var target = lastFocus && lastFocus !== document.body && document.contains(lastFocus) ? lastFocus : $('exportBtn');
        lastFocus = null;
        hideSheet($('dialog'), function () {
            if (target && target.focus) {
                try { target.focus(); } catch (err) { /* لا شيء */ }
            }
        });
    }

    /* ---------------- نسخ احتياطية تلقائية على الجهاز ---------------- */

    function readSnapshots() {
        try {
            var raw = window.localStorage.getItem(SNAP_KEY);
            var list = raw ? JSON.parse(raw) : [];
            return Array.isArray(list) ? list : [];
        } catch (err) {
            return [];
        }
    }

    function writeSnapshots(list) {
        try {
            window.localStorage.setItem(SNAP_KEY, JSON.stringify(list.slice(0, SNAP_MAX)));
        } catch (err) { /* لا مساحة كافية: لا نعطّل أي شيء آخر */ }
    }

    function pushSnapshot(books, reason) {
        if (!books || !books.length) return;
        var list = readSnapshots();
        var signature = books.length + '|' + books.map(function (b) { return b.id + b.title; }).join('~');
        if (list.length && list[0].signature === signature) return;
        list.unshift({
            at: new Date().toISOString(),
            count: books.length,
            reason: reason || '',
            signature: signature,
            books: books
        });
        writeSnapshots(list);
        renderSnapshots();
    }

    function renderSnapshots() {
        var box = $('snaps');
        var list = $('snapsList');
        if (!box || !list) return;
        var snaps = readSnapshots();
        list.textContent = '';
        if (!snaps.length) {
            box.hidden = true;
            return;
        }
        box.hidden = false;
        snaps.forEach(function (snap) {
            var li = document.createElement('li');
            var label = document.createElement('span');
            var when = new Date(snap.at);
            var stamp = isNaN(when.getTime()) ? snap.at : when.toLocaleString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
            label.textContent = stamp + ' · ' + countLabel(snap.count) + (snap.reason ? ' · ' + snap.reason : '');
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'restore';
            button.textContent = 'استرجاع';
            button.addEventListener('click', function () { askRestore(snap.at); });
            li.appendChild(label);
            li.appendChild(button);
            list.appendChild(li);
        });
    }

    function askRestore(at) {
        var snaps = readSnapshots();
        var snap = null;
        for (var i = 0; i < snaps.length; i++) {
            if (snaps[i].at === at) { snap = snaps[i]; break; }
        }
        if (!snap) return;
        openDialog({
            title: 'استرجاع نسخة سابقة؟',
            text: 'ستعود مكتبتك إلى ' + countLabel(snap.count) + ' كما كانت في هذا الوقت، ويُستبدل ما هو موجود الآن. يمكنك التراجع فوراً بعد الاسترجاع.',
            actions: [
                { label: 'استرجاع', cls: 'btn primary', onClick: function () { restoreSnapshot(snap); } },
                { label: 'إلغاء', cls: 'btn', onClick: closeDialog, autofocus: true }
            ]
        });
    }

    function restoreSnapshot(snap) {
        pushSnapshot(state.books.map(function (b) { return b; }), 'قبل الاسترجاع');
        var restored = [];
        for (var i = 0; i < snap.books.length; i++) {
            var book = sanitizeBook(snap.books[i]);
            if (book) restored.push(book);
        }
        state.books = restored;
        var saved = persist();
        closeDialog();
        render();
        renderSnapshots();
        toast(saved ? 'تم استرجاع النسخة' : 'تم الاسترجاع في الذاكرة فقط، ولم يُحفظ على الجهاز');
    }

    /* ---------------- حالة التخزين على الجهاز ---------------- */

    function fmtBytes(n) {
        if (!n || n < 0) return '';
        if (n < 1024) return n + ' بايت';
        if (n < 1024 * 1024) return Math.round(n / 1024) + ' ك.ب';
        return (n / (1024 * 1024)).toFixed(1) + ' م.ب';
    }

    function updateStorageInfo() {
        var node = $('storageInfo');
        if (!node) return;
        var parts = [];
        var persisted = null;

        function paint() {
            var bits = parts.slice();
            if (persisted === true) bits.push('التخزين محمي من الحذف التلقائي');
            else if (persisted === false) bits.push('التخزين غير محمي من الحذف التلقائي');
            node.textContent = bits.join(' · ');
        }

        if (navigator.storage && navigator.storage.estimate) {
            navigator.storage.estimate().then(function (est) {
                if (est && est.usage) parts.push('المساحة المستخدمة ' + fmtBytes(est.usage));
                paint();
            }).catch(function () {});
        }
        if (navigator.storage && navigator.storage.persisted) {
            navigator.storage.persisted().then(function (already) {
                if (already) { persisted = true; paint(); return; }
                if (navigator.storage.persist) {
                    navigator.storage.persist().then(function (granted) {
                        persisted = !!granted;
                        paint();
                    }).catch(function () { persisted = false; paint(); });
                } else {
                    persisted = false;
                    paint();
                }
            }).catch(function () { persisted = false; paint(); });
        } else {
            persisted = false;
            paint();
        }
        paint();
    }

    /* ---------------- export / import ---------------- */

    function exportPayload() {
        return {
            app: 'maktabati',
            version: SCHEMA,
            exportedAt: new Date().toISOString(),
            count: state.books.length,
            books: state.books
        };
    }

    function stampNow() {
        var d = new Date();
        function p(n) { return (n < 10 ? '0' : '') + n; }
        return todayISO() + '-' + p(d.getHours()) + p(d.getMinutes());
    }

    function copyLibrary() {
        var json = JSON.stringify(exportPayload(), null, 2);
        var msg = $('backupMsg');
        function done() {
            msg.textContent = 'تم نسخ ' + countObj(state.books.length) + ' إلى الحافظة (' + fmtBytes(json.length) + ' من النص). الصقه في أي تطبيق ملاحظات أو أرسله لنفسك.';
            msg.hidden = false;
            toast('تم النسخ إلى الحافظة');
        }
        function fallback() {
            var area = document.createElement('textarea');
            area.value = json;
            area.setAttribute('readonly', 'readonly');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
            document.body.removeChild(area);
            if (ok) done();
            else {
                msg.textContent = 'تعذّر النسخ في هذا المتصفح. استخدم «تصدير المكتبة» لحفظ ملف.';
                msg.hidden = false;
            }
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(json).then(done).catch(fallback);
        } else {
            fallback();
        }
    }

    /* نسخة تلقائية شهرية: تُنزَّل مرة واحدة في الشهر بلا أي سؤال.
       إن منع المتصفح التنزيل (iOS يشترط لمسة أحياناً) لا نُسجّل شيئاً
       سوى ما نعرفه، ويظهر ذلك في سطر «آخر نسخة تلقائية». */
    var AUTO_KEY = 'maktabati.autoBackupAt';

    function monthStamp(d) {
        var m = d.getMonth() + 1;
        return d.getFullYear() + '-' + (m < 10 ? '0' + m : m);
    }

    function autoBackupDue() {
        try { return localStorage.getItem(AUTO_KEY) !== monthStamp(new Date()); }
        catch (err) { return false; }
    }

    function paintAutoInfo() {
        var node = $('autoInfo');
        if (!node) return;
        var raw = null;
        try { raw = localStorage.getItem(AUTO_KEY); } catch (err) { raw = null; }
        if (!raw) { node.textContent = 'لم تُنزَّل نسخة تلقائية بعد.'; return; }
        var parts = raw.split('-');
        var d = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
        var label;
        try {
            label = d.toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
        } catch (err) {
            label = raw;
        }
        node.textContent = 'آخر محاولة نسخة تلقائية: ' + label + '. تحقّق من مجلد التنزيلات.';
    }

    function runAutoBackup() {
        if (!state.books.length || !autoBackupDue()) { paintAutoInfo(); return; }
        var json = JSON.stringify(exportPayload(), null, 2);
        var name = 'maktabati-' + stampNow() + '.json';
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
                if (link.parentNode) document.body.removeChild(link);
                URL.revokeObjectURL(url);
            }, 4000);
            try { localStorage.setItem(AUTO_KEY, monthStamp(new Date())); } catch (err) { /* private mode */ }
        } catch (err) {
            /* صامت: لا نزعج المستخدم بشيء لم يطلبه */
        }
        paintAutoInfo();
    }

    function exportLibrary() {
        var payload = exportPayload();
        var json = JSON.stringify(payload, null, 2);
        var name = 'maktabati-' + stampNow() + '.json';
        var msg = $('backupMsg');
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
                if (link.parentNode) document.body.removeChild(link);
                URL.revokeObjectURL(url);
            }, 4000);
            msg.textContent = state.books.length
                ? 'تم تصدير ' + countObj(state.books.length) + ' في ملف ' + name + ' (' + fmtBytes(json.length) + '). احتفظ به خارج الجهاز.'
                : 'مكتبتك فارغة، لكن أُنشئ ملف نسخة احتياطية فارغ باسم ' + name + '.';
            msg.hidden = false;
            toast('تم تصدير النسخة الاحتياطية');
        } catch (err) {
            msg.textContent = 'تعذّر إنشاء الملف في هذا المتصفح. جرّب فتح الصفحة في Chrome أو Safari.';
            msg.hidden = false;
        }
    }

    function readImport(file) {
        var msg = $('backupMsg');
        if (file.size > 8 * 1024 * 1024) {
            msg.textContent = 'الملف أكبر من أن يكون نسخة احتياطية من مكتبة.';
            msg.hidden = false;
            return;
        }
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
            var cleanBooks = [];
            var skipped = 0;
            for (var i = 0; i < list.length; i++) {
                var book = sanitizeBook(list[i]);
                if (book) cleanBooks.push(book);
                else skipped++;
            }
            if (!cleanBooks.length) {
                msg.textContent = 'لا يحتوي الملف على كتب صالحة.';
                msg.hidden = false;
                return;
            }
            state.pendingImport = cleanBooks;
            var skippedNote = skipped ? '\n\nوسيُتجاهل ' + lineLabel(skipped) + ' في الملف بلا عنوان صالح.' : '';
            openDialog({
                title: 'استيراد المكتبة',
                text: 'الملف يحتوي على ' + countObj(cleanBooks.length) + '، ومكتبتك الحالية تحتوي على ' + countObj(state.books.length) + '.' + skippedNote +
                    '\n\n«استبدال الكل» يحذف مكتبتك الحالية ويستبدلها بما في الملف. «إضافة الجديدة» يُبقي كتبك ويضيف غير الموجود منها.',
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
            pushSnapshot(state.books.slice(), 'قبل الاستبدال');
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
                if (byId[book.id]) book.id = newId();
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
        if (!saved) {
            msg.textContent = 'تم الاستيراد في الذاكرة فقط، ولم يُحفظ على الجهاز.';
        } else if (mode === 'replace') {
            msg.textContent = 'تم استبدال المكتبة، وأصبحت تحتوي على ' + countObj(state.books.length) + '.';
        } else if (added === 0) {
            msg.textContent = 'كل الكتب في الملف موجودة عندك بالفعل، ولم يُضف شيء.';
        } else {
            msg.textContent = 'تمت إضافة ' + countObj(added) + ' من الملف.';
        }
        msg.hidden = false;
        toast(mode === 'replace' ? 'تم استبدال المكتبة' : (added === 0 ? 'لم يُضف شيء' : 'تم الاستيراد'));
    }

    /* ---------------- wiring ---------------- */

    function moveOnEnter(input, next) {
        input.addEventListener('keydown', function (event) {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (next) next.focus();
        });
    }

    function bind() {
        $('openAdd').addEventListener('click', function () { openEditor(null); });
        $('form').addEventListener('submit', saveEditor);
        $('search').addEventListener('input', function (event) {
            var value = event.target.value;
            if (searchTimer) clearTimeout(searchTimer);
            searchTimer = setTimeout(function () {
                state.query = value;
                renderList(false);
            }, 110);
        });
        $('exportBtn').addEventListener('click', exportLibrary);
        $('authorBack').addEventListener('click', clearAuthor);
        $('copyBtn').addEventListener('click', copyLibrary);
        window.addEventListener('storage', function (event) {
            if (event.key !== STORE_KEY) return;
            var fresh = load();
            var before = state.books.map(function (b) { return b.id + ':' + b.title; }).join('|');
            var after = fresh.map(function (b) { return b.id + ':' + b.title; }).join('|');
            if (before === after) return;
            state.books = fresh;
            render();
            renderSnapshots();
            toast('تم تحديث المكتبة من نافذة أخرى');
        });
        $('importBtn').addEventListener('click', function () { $('importFile').click(); });
        $('importFile').addEventListener('change', function (event) {
            var file = event.target.files && event.target.files[0];
            if (file) readImport(file);
            event.target.value = '';
        });

        moveOnEnter($('fTitle'), $('fAuthor'));
        moveOnEnter($('fAuthor'), $('fShelf'));
        moveOnEnter($('fShelf'), $('fPerson'));

        Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (node) {
            node.addEventListener('click', closeEditor);
        });
        var backdrop = document.querySelector('#dialog [data-dlg]');
        if (backdrop) backdrop.addEventListener('click', closeDialog);

        var head = document.querySelector('.head');
        if (head) {
            var onScroll = function () {
                head.classList.toggle('is-stuck', window.scrollY > 4);
            };
            window.addEventListener('scroll', onScroll, { passive: true });
            onScroll();
        }

        document.addEventListener('keydown', function (event) {
            if (event.key !== 'Escape') return;
            if (!$('dialog').hidden) { closeDialog(); return; }
            if (!$('sheet').hidden) closeEditor();
        });
    }

    function init() {
        state.storageOK = storageAvailable();
        state.books = load();
        var prefs = loadPrefs();
        if (prefs && prefs.sort === 'title') state.sort = 'title';
        if (!state.storageOK) {
            showStorageWarning('هذا المتصفح لا يسمح بتخزين البيانات على الجهاز، أو أن التخزين معطّل (وضع التصفح الخاص مثلاً). الكتب التي تضيفها ستبقى حتى إغلاق الصفحة فقط، فاستخدم «تصدير المكتبة» لحفظها في ملف.');
        }
        bind();
        render();
        renderSnapshots();
        updateStorageInfo();
        paintAutoInfo();
        setTimeout(runAutoBackup, 1500);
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
