/*!
 * opencc-lite.js - 自托管的简繁转换器运行时（简体 <-> 繁体）
 *
 * 基于 opencc-js (MIT License) https://github.com/nk2028/opencc-js
 * Trie 核心逻辑与官方一致；词典表用官方 OpenCC 词典，但做了两件事：
 *
 *   1. 体积：词组用「差分编码」存储——冗余词组只存 key（运行时用单字表还原），
 *      只有歧义词组存差异位。整体比官方整包小一半以上。
 *   2. 体积（第二层）：词典数据放在 opencc-lite-N.dat 里，而不是塞进这个 js。
 *      原因：仓库的字体子集 workflow 会扫描所有 .js/.txt 文件，词典里有近 5000
 *      个汉字，混在 .js 里会把字体子集重新撑大。数据放 .dat 就扫不到。
 *
 * 同源加载，不再从 jsDelivr 拉 1.12MB 的整包，国内访问也不会被卡住；
 * 而且只有访客真的点「繁體」时才会下载。
 *
 * 转换结果与官方 opencc-js 逐字一致（已用全词典差分验证）。
 *
 * 用法：
 *   window.OpenCCLite.load().then(function (api) {
 *     var toTw = api.Converter({ from: 'cn', to: 'tw' });
 *   });
 */
(function (global) {
  'use strict';

  var PARTS = ['opencc-lite-1.dat', 'opencc-lite-2.dat', 'opencc-lite-3.dat'];

  var SEP = '\u0001';  // key 与载荷之间的分隔符
  var OSEP = '\u0002'; // 差分操作之间的分隔符

  var scriptSrc = (document.currentScript && document.currentScript.src) || '';
  var base = scriptSrc || (global.location && global.location.href) || '';

  var DICT = null;
  var charMap = null;

  // 单字级展开：逐字查 STCharacters（与官方 STCharacters 词典一致）
  function charLevel(s) {
    if (!charMap) {
      charMap = Object.create(null);
      var m = DICT.STCharacters.split('|');
      for (var i = 0; i < m.length; i++) {
        var line = m[i];
        if (!line) continue;
        var sp = line.indexOf(' ');
        if (sp < 1) continue;
        charMap[line.slice(0, sp)] = line.slice(sp + 1);
      }
    }
    var out = '';
    for (var j = 0; j < s.length; j++) {
      var c = s.charAt(j);
      out += (c in charMap) ? charMap[c] : c;
    }
    return out;
  }

  // 还原一个词组的值：base 是单字级展开，payload 是差异描述
  function decodePhrase(baseText, payload) {
    if (payload.charAt(0) === '=') return payload.slice(1);
    var out = '';
    var cur = 0;
    var ops = payload.split(OSEP);
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (!op) continue;
      var ci = op.indexOf(':');
      var pos = parseInt(op.slice(0, ci), 10);
      out += baseText.slice(cur, pos) + op.slice(ci + 1);
      cur = pos + 1;
    }
    return out + baseText.slice(cur);
  }

  function Trie() {
    this.map = new Map();
  }

  Trie.prototype.addWord = function (s, v) {
    var map = this.map;
    for (var i = 0; i < s.length; i++) {
      var c = s.codePointAt(i);
      if (c > 0xffff) i++;
      var next = map.get(c);
      if (next == null) { next = new Map(); map.set(c, next); }
      map = next;
    }
    map.trie_val = v;
  };

  // 普通词典：'key value|key value|...'
  Trie.prototype.loadDict = function (d) {
    if (!d) return;
    var list = d.split('|');
    for (var i = 0; i < list.length; i++) {
      var line = list[i];
      if (!line) continue;
      var sp = line.indexOf(' ');
      if (sp < 1) continue;
      this.addWord(line.slice(0, sp), line.slice(sp + 1));
    }
  };

  // 词组词典（三段编码）：
  //   'key'                 -> 值等于 key 的单字级展开（冗余词组，只存 key）
  //   'key<SEP>pos:repl'    -> 相对单字级展开的差异
  //   'key value'           -> 直接给出值（长度不一致时）
  Trie.prototype.loadPhraseDict = function (d) {
    if (!d) return;
    var list = d.split('|');
    for (var i = 0; i < list.length; i++) {
      var line = list[i];
      if (!line) continue;
      var u = line.indexOf(SEP);
      if (u < 0) {
        var sp = line.indexOf(' ');
        if (sp > 0) {
          this.addWord(line.slice(0, sp), line.slice(sp + 1));
        } else {
          this.addWord(line, charLevel(line));
        }
      } else {
        var key = line.slice(0, u);
        this.addWord(key, decodePhrase(charLevel(key), line.slice(u + 1)));
      }
    }
  };

  Trie.prototype.convert = function (s) {
    var t = this.map;
    var n = s.length, arr = [], orig_i = null;
    for (var i = 0; i < n;) {
      var t_curr = t, k = 0, v;
      for (var j = i; j < n;) {
        var x = s.codePointAt(j);
        j += x > 0xffff ? 2 : 1;
        var t_next = t_curr.get(x);
        if (typeof t_next === 'undefined') break;
        t_curr = t_next;
        var v_curr = t_curr.trie_val;
        if (typeof v_curr !== 'undefined') { k = j; v = v_curr; }
      }
      if (k > 0) {
        if (orig_i !== null) { arr.push(s.slice(orig_i, i)); orig_i = null; }
        arr.push(v);
        i = k;
      } else {
        if (orig_i === null) orig_i = i;
        i += s.codePointAt(i) > 0xffff ? 2 : 1;
      }
    }
    if (orig_i !== null) arr.push(s.slice(orig_i, n));
    return arr.join('');
  };

  var cache = {};

  function Converter(options) {
    var key = options.from + '>' + options.to;
    if (cache[key]) return cache[key];
    var tries = [];

    if (options.from === 'cn') {
      var t1 = new Trie();
      t1.loadDict(DICT.STCharacters);
      t1.loadPhraseDict(DICT.STPhrases);
      tries.push(t1);
    }
    if (options.from === 'tw') {
      var t2 = new Trie();
      t2.loadDict(DICT.TWVariantsRev);
      t2.loadDict(DICT.TWVariantsRevPhrases);
      tries.push(t2);
    }
    if (options.to === 'tw') {
      var t3 = new Trie();
      t3.loadDict(DICT.TWVariants);
      tries.push(t3);
    }
    if (options.to === 'cn') {
      var t4 = new Trie();
      t4.loadDict(DICT.TSCharacters);
      t4.loadDict(DICT.TSPhrases);
      tries.push(t4);
    }

    if (!tries.length) throw new Error('unsupported conversion ' + key);
    var fn = function (s) {
      for (var i = 0; i < tries.length; i++) s = tries[i].convert(s);
      return s;
    };
    cache[key] = fn;
    return fn;
  }

  // 词典分片：每片是若干行 "名称<TAB>数据"，同名的数据按顺序拼起来。
  function parseParts(texts) {
    var dict = {};
    for (var t = 0; t < texts.length; t++) {
      var lines = texts[t].split('\n');
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (!line || line.charAt(0) === '#') continue;
        var tab = line.indexOf('\t');
        if (tab < 1) continue;
        var name = line.slice(0, tab);
        dict[name] = (dict[name] || '') + line.slice(tab + 1);
      }
    }
    return dict;
  }

  var loading = null;

  function load() {
    if (loading) return loading;
    loading = Promise.all(PARTS.map(function (name) {
      return fetch(new URL(name, base)).then(function (res) {
        if (!res.ok) throw new Error('failed to load ' + name + ': ' + res.status);
        return res.text();
      });
    })).then(function (texts) {
      DICT = parseParts(texts);
      return { Converter: Converter };
    });
    return loading;
  }

  global.OpenCCLite = { load: load };
})(typeof window !== 'undefined' ? window : this);
