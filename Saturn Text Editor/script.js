'use strict';

/* ═══════════════════════════════════════════
   STORAGE
═══════════════════════════════════════════ */
const FOLDERS_KEY = 'saturn_folders';

function loadFolders() {
  try {
    const arr = JSON.parse(localStorage.getItem(FOLDERS_KEY) || '[]');
    return arr.sort((a,b) => a.localeCompare(b,undefined,{sensitivity:'base'}));
  } catch { return []; }
}
function saveFolders(arr) {
  localStorage.setItem(FOLDERS_KEY, JSON.stringify(arr));
}
function loadFiles() {
  const files = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('saturn_file_')) {
      try { const o = JSON.parse(localStorage.getItem(k)); if (o && o.id) files.push(o); }
      catch {}
    }
  }
  return files.sort((a,b) => a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
}
function loadFilesInFolder(folder) { return loadFiles().filter(f => f.folder === folder); }
function saveFile(f) { localStorage.setItem(f.id, JSON.stringify(f)); }
function deleteFileById(id) { localStorage.removeItem(id); }
function getFile(id) { try { return JSON.parse(localStorage.getItem(id)); } catch { return null; } }
function newFileId() { return 'saturn_file_' + Date.now() + '_' + Math.random().toString(36).slice(2,7); }
function folderExists(name, exclude) {
  return loadFolders().some(f => f !== exclude && f.toLowerCase() === name.toLowerCase());
}
function fileExistsInFolder(name, folder, excludeId) {
  return loadFilesInFolder(folder).some(f => f.id !== excludeId && f.name.toLowerCase() === name.toLowerCase());
}

/* ═══════════════════════════════════════════
   STATE
═══════════════════════════════════════════ */
const state = {
  currentFolder: null,
  currentFileId: null,
  isDirty: false,
  saveTimer: null,
  savedRange: null,
};

/* ═══════════════════════════════════════════
   EDITOR HELPERS
═══════════════════════════════════════════ */
const ed = () => document.getElementById('editor');

function getEditorText() {
  const e = ed();
  if (!e) return '';
  let html = e.innerHTML;
  html = html.replace(/<br\s*\/?>/gi, '\n');
  html = html.replace(/<\/div>/gi, '\n');
  html = html.replace(/<\/p>/gi, '\n');
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  return tmp.textContent || '';
}

function setEditorHTML(html) {
  const e = ed();
  if (!e) return;
  e.innerHTML = html || '';
}

function getEditorHTML() {
  return ed() ? ed().innerHTML : '';
}

/* Save & restore selection across format button clicks */
function saveSelection() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    state.savedRange = sel.getRangeAt(0).cloneRange();
  }
}
function restoreSelection() {
  if (!state.savedRange) return false;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(state.savedRange);
  return true;
}
function hasSelection() {
  const sel = window.getSelection();
  return sel && !sel.isCollapsed;
}

/* ═══════════════════════════════════════════
   LINE NUMBERS
═══════════════════════════════════════════ */
function updateLineNums() {
  const e = ed();
  const ln = document.getElementById('lineNums');
  if (!e || !ln) return;

  const text = getEditorText();
  const count = Math.max(text.split('\n').length, 1);

  let html = '';
  for (let i = 1; i <= count; i++) html += `<div>${i}</div>`;
  ln.innerHTML = html;

  const scroll = document.getElementById('editorScroll');
  if (scroll) ln.scrollTop = scroll.scrollTop;
}

/* ═══════════════════════════════════════════
   STATS & CURSOR
═══════════════════════════════════════════ */
function updateStats() {
  const t = getEditorText();
  const words = t.trim() ? t.trim().split(/\s+/).length : 0;
  document.getElementById('wordCount').textContent = words + ' words';
  document.getElementById('charCount').textContent = t.length + ' chars';
  document.getElementById('lineCount').textContent = Math.max(t.split('\n').length,1) + ' lines';
}

function updateCursor() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const pre = document.createRange();
  pre.selectNodeContents(ed());
  pre.setEnd(range.startContainer, range.startOffset);
  const text = pre.toString();
  const lines = text.split('\n');
  document.getElementById('cursorPos').textContent = `Ln ${lines.length}, Col ${lines[lines.length-1].length+1}`;
}

/* ═══════════════════════════════════════════
   OPEN / CLOSE / RESET
═══════════════════════════════════════════ */
function openFile(file) {
  state.currentFileId = file.id;
  state.currentFolder = file.folder;

  const e = ed();
  e.innerHTML = file.content || '';
  e.contentEditable = 'true';

  document.getElementById('emptyState').style.display = 'none';

  renderSidebar();
  renderTopbar();
  updateStats();
  updateLineNums();
  markClean();
  document.getElementById('lastSaved').textContent = timeAgo(file.updated);
}

function closeFile() {
  state.currentFileId = null;
  resetEditor(false);
  renderSidebar();
  renderTopbar();
}

function resetEditor(resetFolder = true) {
  if (resetFolder) state.currentFolder = null;
  const e = ed();
  e.innerHTML = '';
  e.contentEditable = 'false';
  document.getElementById('emptyState').style.display = 'flex';
  updateStats();
  updateLineNums();
  renderTopbar();
  markClean();
  document.getElementById('lastSaved').textContent = '—';
  document.getElementById('cursorPos').textContent = '—';
}

function toggleFolder(folder) {
  if (state.currentFolder === folder) {
    state.currentFolder = null;
    state.currentFileId = null;
    resetEditor(false);
    state.currentFolder = null;
  } else {
    state.currentFolder = folder;
    state.currentFileId = null;
    resetEditor(false);
    state.currentFolder = folder;
  }
  renderSidebar();
  renderTopbar();
}

/* ═══════════════════════════════════════════
   AUTOSAVE
═══════════════════════════════════════════ */
function autoSave() {
  if (!state.currentFileId) return;
  const file = getFile(state.currentFileId);
  if (!file) return;
  file.content = getEditorHTML();
  file.updated = Date.now();
  saveFile(file);
  markClean();
  document.getElementById('lastSaved').textContent = 'just now';
  updateStorageInfo();
}
function markDirty() {
  state.isDirty = true;
  document.getElementById('statusDot').classList.add('dirty');
  document.getElementById('statusLabel').textContent = 'Unsaved';
}
function markClean() {
  state.isDirty = false;
  document.getElementById('statusDot').classList.remove('dirty');
  document.getElementById('statusLabel').textContent = state.currentFileId ? 'Saved' : 'Ready';
}
function onEditorChange() {
  if (!state.currentFileId) return;
  updateStats();
  updateLineNums();
  markDirty();
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(autoSave, 1200);
}

/* ═══════════════════════════════════════════
   RICH TEXT FORMATTING
   ─────────────────────────────────────────
   applyInlineStyle() is the core helper that
   handles font, size, AND color in one span —
   so multiple styles can stack without nesting
   a new span each time.
═══════════════════════════════════════════ */

function fmtCmd(cmd, value) {
  restoreSelection();
  if (!hasSelection()) { showToast('Select text first'); return; }
  document.execCommand(cmd, false, value || null);
  onEditorChange();
  updateFormatButtons();
}

function fmtBold()      { fmtCmd('bold'); }
function fmtItalic()    { fmtCmd('italic'); }
function fmtUnderline() { fmtCmd('underline'); }
function fmtStrike()    { fmtCmd('strikeThrough'); }

/**
 * Smart inline-style applicator.
 * Applies `prop` (e.g. 'color', 'fontSize', 'fontFamily') with `value`
 * to the current selection.
 *
 * Strategy:
 *  1. If the entire selection is already inside a single <span> that has
 *     no children elements (pure text span), just update that span's style.
 *  2. Otherwise extract the selection contents, wrap in a new <span>,
 *     and set the style — then merge any sibling spans that have
 *     identical styles (prevents over-nesting on repeated clicks).
 */
function applyInlineStyle(prop, value) {
  restoreSelection();
  if (!hasSelection()) return false;

  const sel = window.getSelection();
  if (!sel.rangeCount) return false;
  const range = sel.getRangeAt(0);

  /* ── Try to reuse the parent span ── */
  const ancestor = range.commonAncestorContainer;
  const parentSpan = (ancestor.nodeType === Node.TEXT_NODE)
    ? ancestor.parentElement
    : ancestor;

  if (
    parentSpan &&
    parentSpan.tagName === 'SPAN' &&
    parentSpan.childElementCount === 0 &&  // no nested elements
    ed().contains(parentSpan)
  ) {
    // Check that the range covers the entire span text (or is fully inside)
    parentSpan.style[prop] = value;
    onEditorChange();
    return true;
  }

  /* ── Wrap selection in a new span ── */
  const span = document.createElement('span');
  span.style[prop] = value;
  try {
    range.surroundContents(span);
  } catch {
    const frag = range.extractContents();
    span.appendChild(frag);
    range.insertNode(span);
  }

  /* ── Merge adjacent sibling spans with same styles (housekeeping) ── */
  mergeAdjacentSpans(span);

  onEditorChange();
  return true;
}

/**
 * After inserting `span`, check if its immediately preceding / following
 * siblings are also <span> elements with the same computed style string.
 * If yes, merge them into one span to keep the DOM tidy.
 */
function mergeAdjacentSpans(span) {
  function styleStr(el) { return el.style ? el.style.cssText : ''; }

  // Merge with previous sibling
  const prev = span.previousElementSibling;
  if (prev && prev.tagName === 'SPAN' && styleStr(prev) === styleStr(span) && prev.childElementCount === 0) {
    span.textContent = prev.textContent + span.textContent;
    prev.remove();
  }

  // Merge with next sibling
  const next = span.nextElementSibling;
  if (next && next.tagName === 'SPAN' && styleStr(next) === styleStr(span) && next.childElementCount === 0) {
    span.textContent = span.textContent + next.textContent;
    next.remove();
  }
}

function fmtFont(family) {
  if (!family) return;
  restoreSelection();
  if (!hasSelection()) {
    showToast('Select text first');
    document.getElementById('ffSelect').value = '';
    return;
  }
  applyInlineStyle('fontFamily', family);
  document.getElementById('ffSelect').value = '';
}

function fmtSize(size) {
  if (!size) return;
  restoreSelection();
  if (!hasSelection()) {
    showToast('Select text first');
    document.getElementById('fsSelect').value = '';
    return;
  }
  applyInlineStyle('fontSize', size);
  document.getElementById('fsSelect').value = '';
}

function fmtColor(hex) {
  restoreSelection();
  if (!hasSelection()) { showToast('Select text first'); return; }
  applyInlineStyle('color', hex);
  showToast('Color applied');
}

function clearFmt() {
  restoreSelection();
  if (!hasSelection()) { showToast('Select text first'); return; }
  document.execCommand('removeFormat', false, null);
  const sel = window.getSelection();
  if (sel.rangeCount) {
    const range = sel.getRangeAt(0);
    const frag = range.extractContents();
    const tmp = document.createElement('div');
    tmp.appendChild(frag);
    tmp.querySelectorAll('span,[style],[face],[size]').forEach(el => {
      while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
      el.remove();
    });
    range.insertNode(tmp);
    while (tmp.firstChild) tmp.parentNode.insertBefore(tmp.firstChild, tmp);
    tmp.remove();
  }
  onEditorChange();
  showToast('Formatting cleared');
}

/* Update bold/italic/underline button active state */
function updateFormatButtons() {
  document.getElementById('btnBold').classList.toggle('on', document.queryCommandState('bold'));
  document.getElementById('btnItalic').classList.toggle('on', document.queryCommandState('italic'));
  document.getElementById('btnUnder').classList.toggle('on', document.queryCommandState('underline'));
  document.getElementById('btnStrike').classList.toggle('on', document.queryCommandState('strikeThrough'));
}

/* ═══════════════════════════════════════════
   FIND & REPLACE
═══════════════════════════════════════════ */
function toggleFind() {
  const bar = document.getElementById('findBar');
  bar.classList.toggle('open');
  if (bar.classList.contains('open')) document.getElementById('findInput').focus();
  else document.getElementById('findCount').textContent = '';
}

function doFind() {
  const q = document.getElementById('findInput').value;
  const cnt = document.getElementById('findCount');
  if (!q) { cnt.textContent = ''; return; }
  const text = getEditorText();
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), 'gi');
  const m = (text.match(re) || []).length;
  cnt.textContent = m + ' match' + (m !== 1 ? 'es' : '');
}

function doReplace() {
  if (!state.currentFileId) return;
  const q = document.getElementById('findInput').value;
  const r = document.getElementById('replaceInput').value;
  if (!q) return;
  const text = getEditorText();
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), 'i');
  if (!re.test(text)) return;
  replaceInEditor(re, r, false);
  doFind();
}

function doReplaceAll() {
  if (!state.currentFileId) return;
  const q = document.getElementById('findInput').value;
  const r = document.getElementById('replaceInput').value;
  if (!q) return;
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), 'gi');
  const hits = (getEditorText().match(re) || []).length;
  replaceInEditor(re, r, true);
  showToast(`Replaced ${hits} occurrence${hits!==1?'s':''}`);
  document.getElementById('findCount').textContent = '0 matches';
}

function replaceInEditor(re, replacement, all) {
  const e = ed();
  const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  for (const node of nodes) {
    if (all) {
      node.textContent = node.textContent.replace(re, replacement);
    } else {
      if (re.test(node.textContent)) {
        node.textContent = node.textContent.replace(re, replacement);
        re.lastIndex = 0;
        break;
      }
    }
  }
  onEditorChange();
}

/* ═══════════════════════════════════════════
   SIDEBAR RENDER
═══════════════════════════════════════════ */
function renderSidebar() {
  const list = document.getElementById('fileList');
  list.innerHTML = '';

  const folders = loadFolders();
  const files = loadFiles();

  if (!folders.length) {
    list.innerHTML = `<div style="padding:20px 12px;font-size:12px;color:var(--text-faint);text-align:center;line-height:1.7;">
      No folders yet.<br><span style="color:var(--accent);font-weight:600;">New Folder</span> to start.
    </div>`;
    return;
  }

  folders.forEach(folder => {
    const isOpen = folder === state.currentFolder;
    const fRow = document.createElement('div');
    fRow.className = 'folder-row' + (isOpen ? ' open' : '');
    fRow.innerHTML = `
      <i class="ti ti-${isOpen?'folder-open':'folder'}"></i>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(folder)}</span>
      <i class="ti ti-chevron-right chevron"></i>`;
    fRow.addEventListener('click', () => toggleFolder(folder));
    fRow.addEventListener('contextmenu', e => { e.preventDefault(); showFolderCtx(e, folder); });
    list.appendChild(fRow);

    if (isOpen) {
      const under = document.createElement('div');
      under.className = 'files-under';

      const folderFiles = files.filter(f => f.folder === folder);
      if (!folderFiles.length) {
        const emp = document.createElement('div');
        emp.style.cssText = 'padding:4px 10px 4px 14px;font-size:11px;color:var(--text-faint);';
        emp.textContent = 'Empty folder';
        under.appendChild(emp);
      }

      folderFiles.forEach(file => {
        const fEl = document.createElement('div');
        fEl.className = 'file-row' + (file.id === state.currentFileId ? ' active' : '');
        fEl.innerHTML = `<i class="ti ti-file-text"></i><span class="fname">${esc(file.name)}</span>`;
        fEl.addEventListener('click', () => openFile(file));
        fEl.addEventListener('contextmenu', e => { e.preventDefault(); showFileCtx(e, file); });
        under.appendChild(fEl);
      });

      const newBtn = document.createElement('div');
      newBtn.className = 'new-file-btn';
      newBtn.innerHTML = `<i class="ti ti-plus" style="font-size:12px"></i> New file`;
      newBtn.addEventListener('click', createFile);
      under.appendChild(newBtn);

      list.appendChild(under);
    }
  });
}

/* ═══════════════════════════════════════════
   TOPBAR RENDER
═══════════════════════════════════════════ */
function renderTopbar() {
  const bc = document.getElementById('breadcrumb');
  const actions = document.getElementById('topbarActions');
  const fbar = document.getElementById('formatBar');
  actions.innerHTML = '';

  if (state.currentFileId) {
    const file = getFile(state.currentFileId);
    if (!file) return;
    bc.innerHTML = `
      <i class="ti ti-folder" style="color:var(--text-faint)"></i>
      <span style="color:var(--text-muted)">${esc(file.folder)}</span>
      <span class="crumb-sep">/</span>
      <i class="ti ti-file-text" style="color:var(--accent)"></i>
      <span class="crumb-file">${esc(file.name)}</span>`;
    addTbBtn(actions,'ti-pencil','Rename',renameFile,'');
    addTbBtn(actions,'ti-copy','Copy',copyAll,'');
    addTbBtn(actions,'ti-download','Download',downloadFile,'primary');
    addTbSep(actions);
    addTbBtn(actions,'ti-trash','Delete',deleteFile,'danger');
    addTbBtn(actions,'ti-x','Close',closeFile,'');
    fbar.classList.add('visible');

  } else if (state.currentFolder) {
    bc.innerHTML = `
      <i class="ti ti-folder-open" style="color:var(--accent)"></i>
      <span style="color:var(--text)">${esc(state.currentFolder)}</span>`;
    addTbBtn(actions,'ti-file-plus','New file',createFile,'primary');
    addTbSep(actions);
    addTbBtn(actions,'ti-pencil','Rename folder',renameFolder,'');
    addTbBtn(actions,'ti-trash','Delete folder',()=>deleteFolder(state.currentFolder),'danger');
    fbar.classList.remove('visible');

  } else {
    bc.innerHTML = `
      <i class="ti ti-planet" style="color:var(--text-faint)"></i>
      <span style="color:var(--text-faint)">Select a file to edit</span>`;
    fbar.classList.remove('visible');
  }
}

function addTbBtn(parent,icon,label,fn,variant) {
  const b = document.createElement('button');
  b.className = 'tb-btn' + (variant?' '+variant:'');
  b.innerHTML = `<i class="ti ${icon}"></i><span>${esc(label)}</span>`;
  b.addEventListener('click', fn);
  parent.appendChild(b);
}
function addTbSep(parent) {
  const d = document.createElement('div');
  d.className = 'tb-sep';
  parent.appendChild(d);
}

function updateStorageInfo() {
  const el = document.getElementById('storageInfo');
  const folders = loadFolders().length;
  const files = loadFiles().length;
  if (el) el.textContent = `${folders} folder${folders!==1?'s':''} · ${files} file${files!==1?'s':''}`;
}

/* ═══════════════════════════════════════════
   CRUD
═══════════════════════════════════════════ */
function showModal({title, defaultValue, validateFn, onConfirm}) {
  const overlay = document.getElementById('modalOverlay');
  document.getElementById('modalTitle').textContent = title;
  const input = document.getElementById('modalInput');
  input.value = defaultValue || '';
  document.getElementById('modalError').textContent = '';
  overlay.classList.add('show');
  setTimeout(() => { input.focus(); input.select(); }, 60);

  function tryConfirm() {
    const val = input.value.trim();
    if (!val) { document.getElementById('modalError').textContent = 'Name cannot be empty.'; return; }
    if (validateFn) {
      const err = validateFn(val);
      if (err) { document.getElementById('modalError').textContent = err; return; }
    }
    close();
    onConfirm(val);
  }
  function close() {
    overlay.classList.remove('show');
    document.getElementById('modalOk').onclick = null;
    document.getElementById('modalCancel').onclick = null;
    input.onkeydown = null;
  }
  document.getElementById('modalOk').onclick = tryConfirm;
  document.getElementById('modalCancel').onclick = close;
  input.onkeydown = e => { if (e.key==='Enter') tryConfirm(); if (e.key==='Escape') close(); };
}

function createFolder() {
  showModal({ title:'New Folder',
    validateFn: n => folderExists(n) ? 'A folder with that name already exists.' : null,
    onConfirm(name) {
      const folders = loadFolders();
      folders.push(name);
      saveFolders(folders);
      state.currentFolder = name;
      renderSidebar(); renderTopbar(); updateStorageInfo();
      showToast('Folder created');
    }
  });
}
function renameFolder() {
  if (!state.currentFolder) return;
  const old = state.currentFolder;
  showModal({ title:'Rename Folder', defaultValue: old,
    validateFn: n => (n!==old && folderExists(n)) ? 'Name already exists.' : null,
    onConfirm(name) {
      if (name===old) return;
      const folders = loadFolders();
      folders[folders.indexOf(old)] = name;
      saveFolders(folders);
      loadFilesInFolder(old).forEach(f => { f.folder=name; saveFile(f); });
      state.currentFolder = name;
      renderSidebar(); renderTopbar();
      showToast('Folder renamed');
    }
  });
}
function deleteFolder(folder) {
  if (!folder) return;
  if (!confirm(`Delete folder "${folder}" and all its files?`)) return;
  loadFilesInFolder(folder).forEach(f => deleteFileById(f.id));
  saveFolders(loadFolders().filter(f=>f!==folder));
  state.currentFolder = null; state.currentFileId = null;
  resetEditor(true); renderSidebar(); updateStorageInfo();
  showToast('Folder deleted');
}

function createFile() {
  if (!state.currentFolder) { showToast('Select a folder first'); return; }
  const folder = state.currentFolder;
  showModal({ title:'New File', defaultValue:'untitled.txt',
    validateFn: n => {
      const nm = n.includes('.') ? n : n+'.txt';
      return fileExistsInFolder(nm,folder) ? 'File already exists.' : null;
    },
    onConfirm(name) {
      if (!name.includes('.')) name += '.txt';
      const file = { id:newFileId(), name, folder, content:'', updated:Date.now() };
      saveFile(file); openFile(file); updateStorageInfo();
      showToast('File created');
    }
  });
}
function renameFile() {
  if (!state.currentFileId) return;
  const file = getFile(state.currentFileId);
  if (!file) return;
  showModal({ title:'Rename File', defaultValue:file.name,
    validateFn: n => (n!==file.name && fileExistsInFolder(n,file.folder,file.id)) ? 'File already exists.' : null,
    onConfirm(name) {
      if (name===file.name) return;
      file.name=name; file.updated=Date.now(); saveFile(file);
      renderSidebar(); renderTopbar();
      showToast('File renamed');
    }
  });
}
function deleteFile() {
  if (!state.currentFileId) return;
  const file = getFile(state.currentFileId);
  if (!confirm(`Delete "${file?.name}"?`)) return;
  deleteFileById(state.currentFileId);
  state.currentFileId = null;
  resetEditor(false); renderSidebar(); updateStorageInfo();
  showToast('File deleted');
}

function copyAll() {
  const text = getEditorText();
  navigator.clipboard.writeText(text)
    .then(()=>showToast('Copied'))
    .catch(()=>showToast('Copy failed'));
}
function downloadFile() {
  if (!state.currentFileId) return;
  const file = getFile(state.currentFileId);
  if (!file) return;
  const text = getEditorText();
  const blob = new Blob([text], {type:'text/plain;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name.replace(/\.[^.]+$/,'') + '.txt';
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Downloaded as .txt');
}

/* ═══════════════════════════════════════════
   CONTEXT MENUS
═══════════════════════════════════════════ */
function showFolderCtx(e,folder) {
  showCtx(e,[
    {icon:'ti-file-plus',label:'New file',fn:()=>{state.currentFolder=folder;renderTopbar();createFile();}},
    {icon:'ti-pencil',label:'Rename',fn:()=>{state.currentFolder=folder;renameFolder();}},
    'sep',
    {icon:'ti-trash',label:'Delete folder',fn:()=>deleteFolder(folder),cls:'red'},
  ]);
}
function showFileCtx(e,file) {
  showCtx(e,[
    {icon:'ti-pencil',label:'Rename',fn:()=>{openFile(file);setTimeout(renameFile,60);}},
    {icon:'ti-copy',label:'Copy content',fn:()=>{const f=getFile(file.id);navigator.clipboard.writeText(f?f.content||'':'').then(()=>showToast('Copied'));}},
    {icon:'ti-download',label:'Download',fn:()=>{openFile(file);setTimeout(downloadFile,60);}},
    'sep',
    {icon:'ti-trash',label:'Delete file',fn:()=>{state.currentFileId=file.id;deleteFile();},cls:'red'},
  ]);
}
function showCtx(e,items) {
  const menu = document.getElementById('ctxMenu');
  menu.innerHTML='';
  items.forEach(item=>{
    if(item==='sep'){const s=document.createElement('div');s.className='ctx-sep';menu.appendChild(s);return;}
    const el=document.createElement('div');
    el.className='ctx-item'+(item.cls?' '+item.cls:'');
    el.innerHTML=`<i class="ti ${item.icon}"></i>${esc(item.label)}`;
    el.onclick=()=>{item.fn();hideCtx();};
    menu.appendChild(el);
  });
  menu.style.left=Math.min(e.clientX,window.innerWidth-165)+'px';
  menu.style.top=Math.min(e.clientY,window.innerHeight-(items.length*34+20))+'px';
  menu.classList.add('show');
}
function hideCtx(){document.getElementById('ctxMenu').classList.remove('show');}

/* ═══════════════════════════════════════════
   TOAST & UTILS
═══════════════════════════════════════════ */
let _tt=null;
function showToast(msg){
  const t=document.getElementById('toast');
  t.textContent=msg;t.classList.add('show');
  clearTimeout(_tt);_tt=setTimeout(()=>t.classList.remove('show'),2200);
}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function timeAgo(ts){
  const d=Date.now()-ts;
  if(d<60000)return'just now';
  if(d<3600000)return Math.floor(d/60000)+'m ago';
  return Math.floor(d/3600000)+'h ago';
}

/* ═══════════════════════════════════════════
   THEME
═══════════════════════════════════════════ */
function toggleTheme(){
  const light=document.body.classList.toggle('light');
  localStorage.setItem('saturn_theme',light?'light':'dark');
  document.getElementById('themeToggle').innerHTML=light
    ?'<i class="ti ti-moon"></i>'
    :'<i class="ti ti-sun"></i>';
}
function applyTheme(){
  if(localStorage.getItem('saturn_theme')==='light'){
    document.body.classList.add('light');
    document.getElementById('themeToggle').innerHTML='<i class="ti ti-moon"></i>';
  }
}

/* ═══════════════════════════════════════════
   INIT & EVENT BINDINGS
═══════════════════════════════════════════ */
window.addEventListener('DOMContentLoaded', () => {
  applyTheme();
  renderSidebar();
  resetEditor(true);
  updateStorageInfo();

  const editor = ed();

  editor.addEventListener('mouseup', () => { saveSelection(); updateCursor(); updateFormatButtons(); });
  editor.addEventListener('keyup', () => { saveSelection(); updateCursor(); updateFormatButtons(); onEditorChange(); });
  editor.addEventListener('input', onEditorChange);

  document.getElementById('formatBar').addEventListener('mousedown', e => {
    if (e.target.closest('button, .cdot, .color-pick-btn, select')) {
      saveSelection();
    }
  });

  document.getElementById('editorScroll').addEventListener('scroll', () => {
    document.getElementById('lineNums').scrollTop = document.getElementById('editorScroll').scrollTop;
  });

  editor.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key==='f') { e.preventDefault(); toggleFind(); }
    if (mod && e.key==='s') { e.preventDefault(); autoSave(); }
    if (mod && e.key==='b') { e.preventDefault(); fmtBold(); }
    if (mod && e.key==='i') { e.preventDefault(); fmtItalic(); }
    if (mod && e.key==='u') { e.preventDefault(); fmtUnderline(); }
    if (e.key==='Tab') { e.preventDefault(); document.execCommand('insertText',false,'    '); }
  });

  document.getElementById('sidebarToggle').addEventListener('click', () => {
    const sb = document.getElementById('sidebar');
    const ov = document.getElementById('sidebarOverlay');
    if (window.innerWidth <= 600) {
      sb.classList.toggle('mobile-open'); ov.classList.toggle('show');
    } else {
      sb.classList.toggle('collapsed');
    }
  });
  document.getElementById('sidebarOverlay').addEventListener('click', () => {
    document.getElementById('sidebar').classList.remove('mobile-open');
    document.getElementById('sidebarOverlay').classList.remove('show');
  });

  document.getElementById('colorPickerInput').addEventListener('change', function() {
    fmtColor(this.value);
  });

  document.addEventListener('click', hideCtx);
  document.addEventListener('contextmenu', e => {
    if (!e.target.closest('.folder-row,.file-row')) hideCtx();
  });
  document.addEventListener('keydown', e => {
    if (e.key==='Escape') {
      document.getElementById('findBar').classList.remove('open');
      hideCtx();
      document.getElementById('modalOverlay').classList.remove('show');
    }
  });

  window.addEventListener('resize', () => {
    updateLineNums();
    if (window.innerWidth>600) document.getElementById('sidebarOverlay').classList.remove('show');
  });
});
