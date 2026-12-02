/* Shared behaviour for every page: mobile menu, phone action bar, clickable contact details. */
(function () {
    var PHONE = '+919999108487';
    var MAPS = 'https://www.google.com/maps/search/?api=1&query=Evidence+HealthCare+Clinic+D-108+Sector+108+Noida+201304';
    var LINKS = [
        ['index.html#why-evidence', 'Why Evidence?'],
        ['index.html#specialists', 'Doctors'],
        ['index.html#services', 'Services'],
        ['pricing.html', 'Pricing'],
        ['resources.html', 'Resources & Health Tools'],
        ['perimenopause-quiz.html', 'Perimenopause Quiz', 'menu-highlight']
    ];
    var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();

    function ready(fn) {
        if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn);
    }

    ready(function () {
        var nav = document.getElementById('navbar') || document.querySelector('nav');

        /* ---- Mobile menu ---- */
        if (nav) {
            var buttons = nav.querySelector('.nav-buttons');
            var btn = nav.querySelector('.mobile-menu-btn');
            if (!btn && buttons) {
                btn = document.createElement('button');
                btn.className = 'mobile-menu-btn';
                btn.innerHTML = '<i class="fas fa-bars"></i>';
                buttons.appendChild(btn);
            }
            // Replace the old div (inline onclick, not keyboard reachable) with a real button
            if (btn && btn.tagName !== 'BUTTON') {
                var b2 = document.createElement('button');
                b2.className = btn.className;
                b2.innerHTML = btn.innerHTML;
                btn.replaceWith(b2);
                btn = b2;
            }
            var menu = document.getElementById('mobileMenu');
            if (!menu) {
                menu = document.createElement('div');
                menu.className = 'mobile-menu';
                menu.id = 'mobileMenu';
                nav.appendChild(menu);
            }
            // Same menu on every page
            menu.innerHTML = '<a href="tel:' + PHONE + '" style="color:#0369a1"><i class="fas fa-phone-alt"></i> Call +91 99991 08487</a>' +
                LINKS.map(function (l) { return '<a href="' + l[0] + '"' + (l[2] ? ' class="' + l[2] + '"' : '') + '>' + l[1] + '</a>'; }).join('') +
                '<a href="book.html" class="menu-highlight">Book an Appointment</a>';

            if (btn) {
                btn.setAttribute('type', 'button');
                btn.setAttribute('aria-label', 'Open menu');
                btn.setAttribute('aria-controls', 'mobileMenu');
                btn.setAttribute('aria-expanded', 'false');
                var setOpen = function (open) {
                    menu.classList.toggle('active', open);
                    btn.setAttribute('aria-expanded', String(open));
                    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
                    btn.innerHTML = open ? '<i class="fas fa-xmark"></i>' : '<i class="fas fa-bars"></i>';
                };
                btn.addEventListener('click', function (e) { e.stopPropagation(); setOpen(!menu.classList.contains('active')); });
                menu.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
                document.addEventListener('click', function (e) { if (!nav.contains(e.target)) setOpen(false); });
                document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
            }
        }

        /* ---- Sticky Call / Directions / Book bar on phones ---- */
        if (!document.querySelector('.mobile-action-bar')) {
            var bar = document.createElement('div');
            bar.className = 'mobile-action-bar';
            bar.setAttribute('aria-label', 'Quick actions');
            var html = '<a href="tel:' + PHONE + '"><i class="fas fa-phone-alt"></i> Call</a>' +
                '<a href="' + MAPS + '" target="_blank" rel="noopener"><i class="fas fa-location-dot"></i> Directions</a>';
            if (page !== 'book.html') html += '<a href="book.html" class="bar-book"><i class="fas fa-calendar-check"></i> Book</a>';
            else bar.style.setProperty('--bar-cols', '2');
            bar.innerHTML = html;
            document.body.appendChild(bar);
            document.body.classList.add('has-action-bar');
        }

        /* ---- Footer: make phone numbers, email and address tappable ---- */
        var footer = document.querySelector('footer');
        if (footer) {
            footer.querySelectorAll('p').forEach(function (p) {
                if (p.querySelector('a')) return;
                var t = p.textContent.trim();
                var wrap = function (href, ext) {
                    var a = document.createElement('a');
                    a.href = href; a.className = 'footer-link';
                    if (ext) { a.target = '_blank'; a.rel = 'noopener'; }
                    while (p.firstChild) a.appendChild(p.firstChild);
                    p.appendChild(a);
                };
                if (/^\+91 99991 08487$/.test(t)) wrap('tel:+919999108487');
                else if (/^\+91 120-4261400$/.test(t)) wrap('tel:+911204261400');
                else if (/@gmail\.com$/.test(t)) wrap('mailto:' + t);
                else if (/^D-108/i.test(t)) wrap(MAPS, true);
            });
            var bottom = footer.querySelector('.footer-bottom');
            if (bottom) bottom.innerHTML = bottom.innerHTML.replace(/&copy;\s*20\d\d/, '&copy; ' + new Date().getFullYear());
        }

        /* ---- Promo popup: once per visit, not on every page load ---- */
        var popup = document.getElementById('laserPopup');
        if (popup) {
            var KEY = 'ehc-popup-dismissed';
            try {
                if (sessionStorage.getItem(KEY)) popup.style.display = 'none';
                var close = popup.querySelector('.close-btn');
                if (close) {
                    close.setAttribute('aria-label', 'Close');
                    close.addEventListener('click', function () { sessionStorage.setItem(KEY, '1'); });
                }
                popup.querySelectorAll('a').forEach(function (a) {
                    a.addEventListener('click', function () { sessionStorage.setItem(KEY, '1'); });
                });
            } catch (e) { /* storage blocked: keep default behaviour */ }
        }
    });
})();
