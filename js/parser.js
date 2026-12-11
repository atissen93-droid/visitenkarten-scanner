/* Visitenkarten-Scanner – Zuordnung von OCR-Text zu Kontaktfeldern.
 * Läuft vollständig lokal im Browser, keine Netzwerkzugriffe. */
(function (global) {
  'use strict';

  const LEGAL_FORMS = /(\bGmbH\b|\bmbH\b|\bAG\b|\bKG\b|\bKGaA\b|\bOHG\b|\bGbR\b|\bUG\b|\be\.\s?K\.|\be\.\s?V\.|\bSE\b|\bPartG\b|\bLtd\.?\b|\bLimited\b|\bInc\.?\b|\bLLC\b|\bCorp\.?\b|\bS\.A\.|\bS\.à\s?r\.l\.|\bB\.V\.|\bN\.V\.|\bS\.r\.l\.|\bS\.p\.A\.|&\s?Co\b|\bGruppe\b|\bGroup\b|\bHolding\b|\bVerlag\b|\bKanzlei\b|\bPraxis\b|\bStiftung\b|\bVerband\b|\bInstitut\b|\bAgentur\b|\bWerke?\b|\bSolutions\b|\bConsulting\b|\bTechnologies\b|\bSystems\b|\bServices\b|\bUniversität\b|\bHochschule\b|\bUniversity\b|\bBank\b|\bSparkasse\b|\bVersicherung(en)?\b)/i;

  const TITLE_WORDS = [
    'geschäftsführ', 'geschaftsfuhr', 'inhaber', 'vorstand', 'vorsitz', 'leiter', 'leitung', 'head of', 'manager', 'managerin',
    'director', 'direktor', 'ceo', 'cto', 'cfo', 'coo', 'cmo', 'cio', 'founder', 'co-founder', 'gründer', 'grunder', 'partner',
    'berater', 'consultant', 'ingenieur', 'engineer', 'developer', 'entwickler', 'vertrieb', 'sales', 'key account', 'account',
    'referent', 'sachbearbeit', 'assistent', 'assistant', 'prokurist', 'rechtsanwalt', 'rechtsanwält', 'anwalt', 'anwältin',
    'steuerberater', 'wirtschaftsprüfer', 'architekt', 'arzt', 'ärztin', 'specialist', 'spezialist', 'officer', 'president',
    'präsident', 'vice', 'vp ', 'teamlead', 'team lead', 'coordinator', 'koordinator', 'analyst', 'designer', 'mitarbeiter',
    'associate', 'owner', 'senior', 'junior', 'projekt', 'project', 'marketing', 'einkauf', 'purchasing', 'business development',
    'experte', 'expert', 'kundenbetreuer', 'kundenberater', 'außendienst', 'innendienst', 'technician', 'techniker', 'meister',
    'administrator', 'sekretär', 'secretary', 'professor', 'dozent', 'lecturer', 'beauftragte', 'chef', 'principal', 'lead ',
    'redakteur', 'editor', 'journalist', 'makler', 'agent', 'vertreter', 'repräsentant', 'representative', 'trainer', 'coach'
  ];

  function deacc(x) { return x.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  const TITLE_WORDS_N = TITLE_WORDS.map((w) => deacc(w));

  const ACADEMIC = /^((?:Prof\.|Professor|Dr\.(?:\s?-?\s?Ing\.)?|Dr\.\s?med\.(?:\s?dent\.)?|Dr\.\s?rer\.\s?\w+\.|Dipl\.\s?-?\s?[A-Za-zäöü]+\.|Mag\.|Ing\.|MBA|M\.\s?Sc\.|B\.\s?Sc\.|M\.\s?A\.|B\.\s?A\.|LL\.\s?M\.|Herr|Frau|Mr\.?|Mrs\.?|Ms\.?)\s*)+/i;

  const PARTICLES = ['von', 'van', 'de', 'der', 'den', 'zu', 'zum', 'zur', 'di', 'da', 'la', 'le', 'del', 'dos', 'du', 'ten', 'ter', 'vom'];

  const FREEMAIL = ['gmail', 'googlemail', 'gmx', 'web', 'yahoo', 'outlook', 'hotmail', 'live', 't-online', 'icloud', 'me', 'mac',
    'aol', 'freenet', 'posteo', 'mailbox', 'protonmail', 'proton', 'arcor', 'online', 'email', 'mail', 'kabelmail', 'vodafone', 'msn'];

  const TLDS = 'de|com|net|org|eu|at|ch|info|io|biz|co|uk|nl|fr|it|es|be|lu|dk|pl|cz|app|online|shop|digital|gmbh|berlin|hamburg|koeln|nrw|bayern|tech|ai|us|ca|se|no|fi|pt|ie|me|team|group|agency|consulting|law|legal|media|studio|design|cloud|systems|solutions|services|energy|immo|haus|health|bio';

  const RE_EMAIL = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;
  const RE_WEB = new RegExp('\\b((?:https?:\\/\\/)?(?:www\\.)?[a-z0-9][a-z0-9\\-]*(?:\\.[a-z0-9\\-]+)*\\.(?:' + TLDS + ')(?:\\/[^\\s,;]*)?)(?![a-z0-9])', 'gi');
  const RE_ZIP_CITY = /(?:^|[\s,|·•])(?:(D|A|CH|DE|AT|FL|L|NL|B)\s?[-–]\s?)?(\d{4,5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\-\/() ]{1,40}?)(?=$|[,|·•]|\s{2,}|\s+(?:Germany|Deutschland|Österreich|Austria|Schweiz|Switzerland)\b)/;
  const RE_STREET = /([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]{1,40}?(?:straße|strasse|str\.|str\b|weg|allee|platz|ring|gasse|damm|ufer|chaussee|steig|pfad|markt|hof|berg|graben|wall|kamp|feld|park|road|street|avenue|ave\.?|lane|boulevard|blvd\.?|promenade|landstraße|bogen|tor|zeile|stieg|brücke|garten|höhe|kai|deich|anger)\s*\.?\s*\d{1,4}\s?[a-zA-Z]?(?:\s?[-–\/]\s?\d{1,4}\s?[a-zA-Z]?)?)/;
  const RE_STREET_GENERIC = /^([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]{2,40}\s\d{1,4}\s?[a-zA-Z]?(?:\s?[-–\/]\s?\d{1,4}\s?[a-zA-Z]?)?)$/;
  const RE_POBOX = /\b(Postfach|P\.?O\.?\s?Box)\s*[\d ]+/i;
  const COUNTRIES = {
    'deutschland': 'Deutschland', 'germany': 'Deutschland', 'österreich': 'Österreich', 'austria': 'Österreich',
    'schweiz': 'Schweiz', 'switzerland': 'Schweiz', 'suisse': 'Schweiz', 'niederlande': 'Niederlande', 'netherlands': 'Niederlande',
    'belgien': 'Belgien', 'belgium': 'Belgien', 'luxemburg': 'Luxemburg', 'luxembourg': 'Luxemburg', 'frankreich': 'Frankreich',
    'france': 'Frankreich', 'italien': 'Italien', 'italy': 'Italien', 'spanien': 'Spanien', 'spain': 'Spanien', 'polen': 'Polen',
    'poland': 'Polen', 'dänemark': 'Dänemark', 'denmark': 'Dänemark', 'usa': 'USA', 'united states': 'USA',
    'united kingdom': 'Vereinigtes Königreich', 'uk': 'Vereinigtes Königreich', 'großbritannien': 'Vereinigtes Königreich',
    'liechtenstein': 'Liechtenstein', 'tschechien': 'Tschechien', 'czech republic': 'Tschechien'
  };
  const COUNTRY_PREFIX = { D: 'Deutschland', DE: 'Deutschland', A: 'Österreich', AT: 'Österreich', CH: 'Schweiz', FL: 'Liechtenstein', L: 'Luxemburg', NL: 'Niederlande', B: 'Belgien' };

  function norm(s) {
    return (s || '').toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[éèê]/g, 'e').replace(/[áàâ]/g, 'a').replace(/[^a-z0-9]/g, '');
  }
  function normLoose(s) { // ä → a (für E-Mail-Adressen ohne Umlaut-Ersatz)
    return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
  }

  function cleanLine(s) {
    return (s || '')
      .replace(/([a-zäöü])stra(?:B|l|13|ss)e\b/g, '$1straße').replace(/\bStra(?:B|l|13)e\b/g, 'Straße')
      .replace(/[​­]/g, '')
      .replace(/[“”„"]/g, '')
      .replace(/^[\s|•·©®™*_=~>«»‹›\-–—:;,.]+/, '')
      .replace(/[\s|•·©®™*_=~<«»‹›\-–—:;,]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Repariert typische OCR-Fehler in E-Mail-Adressen. */
  function fixEmailText(s) {
    return s
      .replace(/\s*(\(at\)|\[at\]|\{at\}|\sat\s)\s*/gi, '@')
      .replace(/\s*(\(dot\)|\[dot\]|\(punkt\)|\[punkt\])\s*/gi, '.')
      .replace(/([A-Za-z0-9._%+\-])\s*@\s*([A-Za-z0-9\-])/g, '$1@$2')
      .replace(/\b([A-Za-z0-9_%+\-]+)\s?([._\-])\s([A-Za-z0-9._%+\-]+@)/g, '$1$2$3')
      .replace(/\b([A-Za-z0-9_%+\-]+)\s([._\-])\s?([A-Za-z0-9._%+\-]+@)/g, '$1$2$3')
      .replace(/(@[A-Za-z0-9\-]+)\s*\.\s*([A-Za-z]{2,})/g, '$1.$2')
      .replace(/(@[A-Za-z0-9\-]+\.[A-Za-z0-9\-]+)\s*\.\s*([A-Za-z]{2,})/g, '$1.$2');
  }

  /** Entfernt als Zeichen erkannte Symbole (Telefon-, Mail-, Web-Icons) am Zeilenanfang. */
  function stripIcon(t) {
    // "0 0162 …", "O +49 …", "@ 0241 …", "& 0171 …"
    let r = t.replace(/^(?:[0OoQDG@&©®%#*>»•■□▪]|\(?\d\)?)\s+(?=(?:\+|00|0)\s?\d)/, '');
    // "a a.tissen@…", "@ info@…", "= www…" (Icon vor E-Mail/Website)
    r = r.replace(/^(?:[@&©®%#*=>»•■□▪Q]|[0Oo])\s+(?=[A-Za-z0-9._%+\-]+(?:\s[A-Za-z0-9._%+\-]+)?\s?@|www\.|https?:)/, '');
    return r;
  }

  function normalizePhone(raw) {
    let s = raw.replace(/[–—]/g, '-').replace(/[oO](?=\d)|(?<=\d)[oO]/g, '0').replace(/[lI|](?=\d)/g, '1');
    s = s.replace(/\(\s*0\s*\)/g, ' ');           // +49 (0) 241 → +49 241
    s = s.replace(/^00(\d)/, '+$1');
    s = s.replace(/[^\d+()\/\-\s]/g, '');
    s = s.replace(/\s*\/\s*/g, ' ').replace(/\s*-\s*/g, '-').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
    const digits = s.replace(/\D/g, '');
    if (digits.length < 6 || digits.length > 16) return null;
    return s;
  }

  const PHONE_LABEL = {
    mobile: /^(mobil(?:e|funk)?|handy|cell(?:phone)?|mob|m|mo|c)\b\.?/i,
    fax: /^(fax|telefax|f|fx)\b\.?/i,
    work: /^(tel(?:efon)?|phone|fon|t|p|ph|office|büro|zentrale|direkt|direct|dw|durchwahl|tel\.?\s?nr|telephone|festnetz|f?on)\b\.?/i
  };
  const RE_PHONE = /((?:mobil(?:e|funk)?|handy|cell(?:phone)?|mob|telefax|fax|tel(?:efon)?|phone|fon|direkt|direct|zentrale|office|büro|durchwahl|[tfmpc])\.?\s*[:.]?\s*)?((?:\+|00|\(0|0)[\d\s()\/.\-–]{5,22}\d)/gi;

  /**
   * @param {Array<{text:string,height?:number,conf?:number}>} rawLines
   * @returns {{fields:Object, lines:Array<{text:string, field:string|null}>}}
   */
  function parse(rawLines) {
    const f = {
      prefix: '', firstName: '', lastName: '', company: '', department: '', title: '',
      phoneWork: '', phoneMobile: '', fax: '', phoneOther: '', email: '', website: '',
      street: '', zip: '', city: '', country: '', notes: ''
    };

    // Zeilen aufbereiten, Segmente an Trennzeichen splitten
    let lines = [];
    rawLines.forEach((l) => {
      const parts = String(l.text || '').split(/\s[|·•]\s|\s{3,}|\s[|]\s?|[|]\s/);
      parts.forEach((p) => {
        const t = cleanLine(p);
        if (t && /[A-Za-z0-9ÄÖÜäöü]/.test(t) && t.replace(/[^A-Za-z0-9ÄÖÜäöüß@+]/g, '').length >= 2) {
          lines.push({ text: stripIcon(t), raw: t, height: l.height || 0, conf: l.conf == null ? 90 : l.conf, field: null, used: false });
        }
      });
    });

    const maxH = Math.max(1, ...lines.map((l) => l.height || 0));

    // 1) E-Mail
    const emails = [];
    lines.forEach((l) => {
      const fixed = fixEmailText(l.text);
      const m = fixed.match(RE_EMAIL);
      if (m) {
        m.forEach((e) => emails.push(e.replace(/[.,;]+$/, '')));
        const rest = fixed.replace(RE_EMAIL, '').replace(/\b(e-?mail|mail|email|e)\b\s*[:.]?/gi, '').trim();
        l.used = rest.replace(/[^A-Za-z0-9]/g, '').length < 3;
        l.field = 'email';
        l.text = l.used ? l.text : rest;
        if (!l.used) l.field = null;
        l._hadEmail = true;
      }
    });
    if (emails.length) {
      f.email = emails[0].toLowerCase();
      if (emails.length > 1) f.notes = addNote(f.notes, 'Weitere E-Mail: ' + emails.slice(1).join(', '));
    }
    const emailDomain = f.email ? f.email.split('@')[1] : '';
    const emailLocal = f.email ? f.email.split('@')[0] : '';
    const domainName = emailDomain ? emailDomain.split('.').slice(-2, -1)[0] : '';
    const isFreemail = FREEMAIL.includes(domainName);

    // 2) Website
    lines.forEach((l) => {
      if (l.used) return;
      const t = l.text.replace(/\s*\.\s*(?=[a-z]{2,}\b)/gi, '.');
      if (/@/.test(t)) return;
      RE_WEB.lastIndex = 0;
      const m = t.match(RE_WEB);
      if (m) {
        const cand = m.find((x) => /www\.|https?:|\.[a-z]{2,}\//i.test(x) || /^[a-z0-9\-]+\.[a-z]{2,}$/i.test(x));
        if (cand && !/^\d+\.\d+/.test(cand) && !/^(str|tel|fax|nr|dr|prof|dipl)\./i.test(cand)) {
          if (!f.website) f.website = cand.replace(/[.,;]+$/, '').toLowerCase();
          const rest = t.replace(RE_WEB, '').replace(/\b(web|www|internet|homepage|website|w|i)\b\s*[:.]?/gi, '').trim();
          if (rest.replace(/[^A-Za-z0-9]/g, '').length < 3) { l.used = true; l.field = 'website'; } else { l.text = rest; }
        }
      }
    });
    let webFromEmail = false;
    if (!f.website && emailDomain && !isFreemail) { f.website = 'www.' + emailDomain; webFromEmail = true; }

    // 3) Telefonnummern
    lines.forEach((l) => {
      if (l.used) return;
      // PLZ-Ort-Zeilen nicht als Telefonnummer interpretieren
      if (RE_ZIP_CITY.test(l.text) && !/(tel|fon|fax|mobil|handy|\+)/i.test(l.text)) return;
      RE_PHONE.lastIndex = 0;
      let m; let found = false; let rest = l.text;
      const labelOfLine = l.text.trim();
      while ((m = RE_PHONE.exec(l.text)) !== null) {
        const label = (m[1] || '').trim();
        const num = normalizePhone(m[2]);
        if (!num) continue;
        const digits = num.replace(/\D/g, '');
        if (!label && !/^\+/.test(num) && digits.length < 7) continue;
        let type = 'work';
        const lab = label || labelOfLine;
        if (PHONE_LABEL.mobile.test(lab) || /^(\+49\s?|0)1[5-7]\d/.test(num.replace(/\s/g, ' ').replace(/^\+49\s?/, '+49 ').replace(/\s/g, ''))) type = 'mobile';
        if (PHONE_LABEL.fax.test(lab)) type = 'fax';
        if (label && PHONE_LABEL.mobile.test(label)) type = 'mobile';
        else if (label && PHONE_LABEL.fax.test(label)) type = 'fax';
        else if (label && PHONE_LABEL.work.test(label)) type = isMobileNumber(num) ? 'mobile' : 'work';
        else if (!label) type = isMobileNumber(num) ? 'mobile' : 'work';
        const key = type === 'mobile' ? 'phoneMobile' : type === 'fax' ? 'fax' : 'phoneWork';
        if (!f[key]) f[key] = num; else if (!f.phoneOther) f.phoneOther = num; else f.notes = addNote(f.notes, 'Weitere Nummer: ' + num);
        rest = rest.replace(m[0], ' ');
        found = true;
        if (!l.field) l.field = key; else l.field = 'multi';
      }
      if (found) {
        const r = cleanLine(rest);
        if (r.replace(/[^A-Za-z0-9]/g, '').length < 3) l.used = true;
        else { l.text = r; if (l.field !== 'multi') l.field = null; }
      }
    });

    // 4) Adresse
    let zipIdx = -1;
    lines.forEach((l, i) => {
      if (l.used || zipIdx >= 0) return;
      const m = l.text.match(RE_ZIP_CITY);
      if (m) {
        f.zip = m[2];
        f.city = cleanLine(m[3].replace(/\b(Germany|Deutschland)\b/i, ''));
        if (m[1]) f.country = COUNTRY_PREFIX[m[1].toUpperCase()] || '';
        zipIdx = i;
        // Straße auf derselben Zeile?
        const before = l.text.slice(0, m.index).trim();
        if (before) {
          const s = before.match(RE_STREET) || before.match(/([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]{2,40}\s\d{1,4}\s?[a-zA-Z]?)\s*,?$/);
          if (s) f.street = cleanLine(s[1]);
          else if (RE_POBOX.test(before)) f.street = cleanLine(before.match(RE_POBOX)[0]);
        }
        const after = l.text.slice(m.index + m[0].length);
        Object.keys(COUNTRIES).forEach((k) => { if (new RegExp('\\b' + k + '\\b', 'i').test(after)) f.country = COUNTRIES[k]; });
        l.used = true; l.field = f.street ? 'address' : 'zipcity';
      }
    });
    lines.forEach((l, i) => {
      if (l.used || f.street) return;
      const m = l.text.match(RE_STREET);
      if (m) { f.street = cleanLine(m[1]); l.used = true; l.field = 'street'; return; }
    });
    if (!f.street && zipIdx > 0) {
      const prev = lines[zipIdx - 1];
      if (prev && !prev.used && (RE_STREET_GENERIC.test(prev.text) || RE_POBOX.test(prev.text))) { f.street = prev.text; prev.used = true; prev.field = 'street'; }
    }
    lines.forEach((l) => {
      if (l.used) return;
      const k = l.text.toLowerCase().replace(/[^a-zäöüß ]/g, '').trim();
      if (COUNTRIES[k]) { f.country = COUNTRIES[k]; l.used = true; l.field = 'country'; }
    });

    // 5) Firma (Rechtsform / Schlagwörter)
    let companyIdx = -1;
    lines.forEach((l, i) => {
      if (l.used || companyIdx >= 0) return;
      if (LEGAL_FORMS.test(l.text) && !/\d{4,}/.test(l.text)) { f.company = l.text; l.used = true; l.field = 'company'; companyIdx = i; }
    });

    // 6) Position / Funktion
    lines.forEach((l) => {
      if (l.used) return;
      const low = ' ' + deacc(l.text.toLowerCase()) + ' ';
      if (/^(abteilung|bereich|department|dept\.?|team)\b/i.test(l.text)) {
        if (!f.department) { f.department = l.text.replace(/^(abteilung|bereich|department|dept\.?)\s*[:.]?\s*/i, ''); l.used = true; l.field = 'department'; }
        return;
      }
      if (TITLE_WORDS_N.some((w) => low.includes(w)) && !/\d{3,}/.test(l.text) && l.text.split(' ').length <= 9 && l.conf >= 45) l._titleCand = true;
    });
    {
      const cands = lines.filter((l) => l._titleCand && !l.used);
      const isSlogan = (l) => l.text.split(' ').length >= 3 && l.text === l.text.toUpperCase();
      const good = cands.filter((l) => !isSlogan(l));
      (good.length ? good : cands).slice(0, 2).forEach((l) => {
        f.title = f.title ? f.title + ', ' + l.text : l.text; l.used = true; l.field = 'title';
      });
    }

    // 7) Name
    const localParts = emailLocal ? emailLocal.split(/[._\-]/).map(normLoose).filter((x) => x.length > 1) : [];
    const localJoined = normLoose(emailLocal);
    let best = null;
    lines.forEach((l, i) => {
      if (l.used) return;
      let t = l.text;
      const acad = (t.match(ACADEMIC) || [''])[0].trim();
      let core = t.replace(ACADEMIC, '').trim();
      let reversed = false;
      if (/^[A-ZÄÖÜ][\wäöüß\-']+,\s*[A-ZÄÖÜ][\wäöüß\-' ]+$/.test(core)) { reversed = true; }
      const words = core.replace(',', '').split(' ').filter(Boolean);
      if (words.length < 2 || words.length > 5) return;
      if (/[\d@\/]/.test(core)) return;
      const okWords = words.every((w) => /^[A-ZÄÖÜÉ][a-zäöüßéèáàçñ'\-]*\.?$/.test(w) || /^[A-ZÄÖÜ][A-ZÄÖÜ'\-]+$/.test(w) || PARTICLES.includes(w.toLowerCase()) || /^[A-Z]\.$/.test(w));
      if (!okWords) return;
      const lowc = ' ' + deacc(core.toLowerCase()) + ' ';
      if (TITLE_WORDS_N.some((w) => lowc.includes(w)) || LEGAL_FORMS.test(core)) return;
      let score = 1;
      if (words.length >= 3 && core === core.toUpperCase()) score -= 2;
      if (acad) score += 3;
      const nw = words.map(normLoose); const nw2 = words.map(norm);
      const hits = nw.filter((w, k) => w.length > 1 && (localParts.includes(w) || localParts.includes(nw2[k]) || localJoined.includes(w) || localJoined.includes(nw2[k]))).length;
      score += hits * 4;
      if (domainName && (nw.some((w) => norm(domainName).includes(w) && w.length > 3))) score -= 3; // eher Firmenname
      score += 3 * ((l.height || 0) / maxH);
      if (words.length === 2 || words.length === 3) score += 1;
      const next = lines[i + 1]; const prev = lines[i - 1];
      if ((next && next.field === 'title') || (prev && prev.field === 'title')) score += 2;
      if (l.conf < 60) score -= 1;
      if (!best || score > best.score) best = { l, score, acad, words, reversed };
    });
    if (best && best.score >= 1.5) {
      const { l, acad, words, reversed } = best;
      if (acad) f.prefix = acad;
      let ws = words.map((w) => w.replace(/,$/, ''));
      if (reversed) { const [last, ...first] = l.text.replace(ACADEMIC, '').split(','); f.lastName = cleanCase(last.trim()); f.firstName = cleanCase(first.join(' ').trim()); }
      else {
        let lastStart = ws.length - 1;
        while (lastStart > 1 && PARTICLES.includes(ws[lastStart - 1].toLowerCase())) lastStart--;
        f.firstName = cleanCase(ws.slice(0, lastStart).join(' '));
        f.lastName = cleanCase(ws.slice(lastStart).join(' '));
      }
      l.used = true; l.field = 'name';
    } else if (localParts.length >= 2 && !isFreemail && /^[a-z]+[._][a-z]+$/.test(emailLocal)) {
      // Fallback: Name aus E-Mail ableiten (z. B. max.mustermann@…)
      f.firstName = cap(localParts[0]); f.lastName = cap(localParts[localParts.length - 1]);
    }

    // Mehrere E-Mails: die zum Namen passende bevorzugen
    if (emails.length > 1 && f.lastName) {
      const ln = normLoose(f.lastName); const ln2 = norm(f.lastName);
      const best = emails.find((e) => { const loc = normLoose(e.split('@')[0]); return loc.includes(ln) || loc.includes(ln2); });
      if (best && best.toLowerCase() !== f.email) {
        f.notes = f.notes.replace(/Weitere E-Mail: .*/, 'Weitere E-Mail: ' + emails.filter((e) => e !== best).join(', '));
        f.email = best.toLowerCase();
        if (webFromEmail) f.website = 'www.' + f.email.split('@')[1];
      }
    }
    // E-Mail-Korrektur: "a tissen@…" → "a.tissen@…", wenn Initiale und Nachname passen
    if (f.email && f.lastName) {
      const emLine = lines.find((l) => l._hadEmail);
      const src = emLine ? fixEmailText(emLine.raw || emLine.text) : '';
      const m = src.match(/\b([a-z])[\s,]+([a-z0-9._%+\-]+)@([a-z0-9.\-]+\.[a-z]{2,})/i);
      if (m && normLoose(m[1]) === normLoose(f.firstName).charAt(0) && normLoose(m[2]) === normLoose(f.lastName)) {
        f.email = (m[1] + '.' + m[2] + '@' + m[3]).toLowerCase();
      }
    }

    // 8) Firma-Fallback: über E-Mail-Domain oder größte verbleibende Zeile
    if (!f.company) {
      const dn = norm(domainName);
      let cand = null;
      if (dn && !isFreemail) {
        cand = lines.find((l) => !l.used && dn.length > 2 && (norm(l.text).includes(dn) || (dn.includes(norm(l.text)) && norm(l.text).length > 3)));
      }
      if (!cand) {
        const plausible = (l) => l.conf >= 65 && !/\d{3,}/.test(l.text) && l.text.length > 2 &&
          l.text.split(' ').filter((w) => w.length <= 2).length <= l.text.split(' ').length / 2;
        const rest = lines.filter((l) => !l.used && plausible(l));
        // Großgeschriebene Zeilen (Logo/Slogan) zuerst, dann nach Schriftgröße
        rest.sort((a, b) => ((b.text === b.text.toUpperCase()) - (a.text === a.text.toUpperCase())) || ((b.height || 0) - (a.height || 0)));
        if (rest.length) cand = rest[0];
      }
      if (cand) { f.company = cand.text; cand.used = true; cand.field = 'company'; }
      else if (dn && !isFreemail) f.company = cap(domainName);
    }

    // Übrige Zeilen in Notizen sammeln? Nein – sie bleiben zur manuellen Zuordnung sichtbar.
    const outLines = lines.map((l) => ({ text: l.text, field: l.used ? l.field : (l.field === 'multi' ? 'multi' : null) }));
    return { fields: f, lines: outLines };
  }

  function isMobileNumber(num) {
    const d = num.replace(/[^\d+]/g, '');
    return /^(\+49|0049|0)1[5-7]\d/.test(d) || /^(\+43|0)6[5-9]\d/.test(d) || /^(\+41|0)7[5-9]\d/.test(d);
  }
  function addNote(n, s) { return n ? n + '\n' + s : s; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function cleanCase(s) {
    // GROSSBUCHSTABEN-NAMEN in normale Schreibweise bringen
    return s.split(' ').map((w) => (/^[A-ZÄÖÜ'\-]{2,}$/.test(w) ? w.charAt(0) + w.slice(1).toLowerCase().replace(/-([a-zäöü])/g, (m, c) => '-' + c.toUpperCase()) : w)).join(' ');
  }

  /** Wendet eine manuelle Zuordnung einer Zeile auf das Feldobjekt an. */
  function applyLine(fields, field, text) {
    const t = cleanLine(text);
    switch (field) {
      case 'fullname': {
        const acad = (t.match(ACADEMIC) || [''])[0].trim();
        const core = t.replace(ACADEMIC, '').trim();
        if (core.includes(',')) { const [a, ...b] = core.split(','); fields.lastName = a.trim(); fields.firstName = b.join(' ').trim(); }
        else {
          const ws = core.split(' ').filter(Boolean);
          let ls = ws.length - 1;
          while (ls > 1 && PARTICLES.includes(ws[ls - 1].toLowerCase())) ls--;
          fields.firstName = ws.slice(0, ls).join(' '); fields.lastName = ws.slice(ls).join(' ');
        }
        if (acad) fields.prefix = acad;
        break;
      }
      case 'email': { const m = fixEmailText(t).match(RE_EMAIL); fields.email = (m ? m[0] : t.replace(/\s/g, '')).toLowerCase(); break; }
      case 'website': fields.website = t.replace(/^(web|www|internet)\s*[:.]\s*/i, '').replace(/\s/g, '').toLowerCase(); break;
      case 'phoneWork': case 'phoneMobile': case 'fax': case 'phoneOther': {
        RE_PHONE.lastIndex = 0; const m = RE_PHONE.exec(t);
        fields[field] = (m && normalizePhone(m[2])) || t; break;
      }
      case 'zipcity': {
        const m = t.match(RE_ZIP_CITY) || t.match(/(?:([A-Z]{1,2})\s?[-–]\s?)?(\d{4,5})\s+(.+)/);
        if (m) { fields.zip = m[2]; fields.city = cleanLine(m[3]); } else fields.city = t;
        break;
      }
      case 'notes': fields.notes = addNote(fields.notes, t); break;
      case 'title': fields.title = fields.title && fields.title !== t ? fields.title + ', ' + t : t; break;
      default: if (field in fields) fields[field] = t;
    }
    return fields;
  }

  global.VKParser = { parse, applyLine, normalizePhone, fixEmailText, cleanLine };
  if (typeof module !== 'undefined') module.exports = global.VKParser;
})(typeof window !== 'undefined' ? window : globalThis);
