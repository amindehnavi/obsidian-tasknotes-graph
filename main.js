const { Plugin, ItemView, Notice, Menu, setIcon } = require('obsidian');
const TYPE = 'tasknotes-graph';
const COLORS = new Map([
  ['Rose','#f36b89'],['Orange','#f48b49'],['Gold','#e9ba36'],['Green','#49bf82'],
  ['Teal','#28b7bc'],['Blue','#539dfa'],['Violet','#a781fa'],['Pink','#e67bc8']
]);
const W = 246, H = 80, DX = 330, DY = 148;
const list = x => Array.isArray(x) ? x : x ? [x] : [];
const title = t => t.title || t.path.split('/').pop().replace(/\.md$/, '');

function linkPath(entry) {
  const raw = String(entry?.uid ?? entry?.path ?? entry ?? '').trim();
  const markdown = raw.match(/^\[.*?\]\((.+)\)$/);
  let name = (markdown?.[1] || raw).replace(/^\[\[|\]\]$/g, '').split(/[|#]/)[0];
  if (markdown) try { name = decodeURIComponent(name.replace(/^<|>$/g, '')); } catch {}
  return name;
}

function graph(tasks, resolve) {
  const nodes = new Map(tasks.map(t => [t.path, t])), edges = [], keys = new Set();
  for (const t of tasks) {
    for (const kind of ['projects','blockedBy']) {
      for (const item of list(t[kind])) {
        const a = resolve(linkPath(item), t.path), b = t.path;
        const key = JSON.stringify([a,b,kind]);
        if (!nodes.has(a) || a === b || keys.has(key)) continue;
        keys.add(key);
        edges.push({a,b,kind});
      }
    }
  }
  return {nodes,edges};
}

function reach(start, edges, both = false) {
  const paths = new Set([start]);
  for (const p of paths) for (const {a,b} of edges) {
    if (p === a) paths.add(b);
    if (both && p === b) paths.add(a);
  }
  return paths;
}

// Keep separate trees together. A shared node is placed once, even in a cycle.
function layout(paths, edges) {
  const pos = new Map(), incoming = new Set(), children = new Map();
  const nested = new Set(edges.filter(e=>e.kind==='projects').map(e=>e.b));
  for (const {a,b,kind} of edges) {
    if (kind==='blockedBy' && nested.has(b)) continue;
    incoming.add(b);
    if (!children.has(a)) children.set(a, []);
    children.get(a).push(b);
  }
  let row = 0, col = 0;
  function place(p, depth) {
    if (pos.has(p)) return;
    const point = {x:depth*DX, y:0};
    pos.set(p, point);
    const first = row;
    for (const child of children.get(p) || []) place(child, depth+1);
    if (row === first) row++;
    point.y = (first+row-1)*DY/2;
  }
  for (const p of paths) if (!incoming.has(p) && children.has(p)) place(p,0);
  for (const p of paths) if (children.has(p)) place(p,0);
  for (const p of paths) if (!pos.has(p)) {
    pos.set(p,{x:col*DX,y:row*DY});
    if (++col === 3) { row++; col = 0; }
  }
  return pos;
}

function curve(a,b) {
  if (b.x > a.x+W) {
    const mid = (a.x+W+b.x)/2;
    return 'M '+(a.x+W)+' '+(a.y+H/2)+' C '+mid+' '+(a.y+H/2)+' '+mid+' '+(b.y+H/2)+' '+b.x+' '+(b.y+H/2);
  }
  const right = Math.max(a.x,b.x)+W+55;
  if (a.x === b.x) return 'M '+(a.x+W)+' '+(a.y+H/2)+' C '+right+' '+(a.y+H/2)+' '+right+' '+(b.y+H/2)+' '+(b.x+W)+' '+(b.y+H/2);
  const x = a.x+W/2, y = a.y+H, end = b.y+H/2;
  if (b.y > a.y) return 'M '+x+' '+y+' Q '+x+' '+end+' '+(b.x+W)+' '+end;
  return 'M '+x+' '+a.y+' Q '+x+' '+(end-40)+' '+(b.x+W)+' '+end;
}

function el(parent,tag,cls,label) {
  const e = parent.ownerDocument.createElement(tag);
  if (cls) e.className = cls;
  if (label) e.textContent = label;
  parent.append(e);
  return e;
}
function button(parent,label,fn,icon,compact=false) {
  const b = el(parent,'button');
  b.title = label;
  b.setAttribute('aria-label',label);
  if (icon) setIcon(b,icon);
  if (!compact) el(b,'span','',label);
  b.onclick = () => Promise.resolve().then(fn).catch(report);
  return b;
}
function report(err) {
  console.error('TaskNotes Graph', err);
  new Notice('Task graph: '+err.message);
}
function svg(parent,tag,attrs) {
  const e = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [k,v] of Object.entries(attrs)) e.setAttribute(k,v);
  parent.append(e);
  return e;
}

class GraphView extends ItemView {
  getViewType() { return TYPE; }
  getDisplayText() { return 'Task graph'; }
  getIcon() { return 'network'; }
  get tn() { return this.app.plugins.getPlugin('tasknotes'); }
  resolve(name, from) {
    return name && this.app.metadataCache.getFirstLinkpathDest(name,from)?.path;
  }
  async onOpen() {
    this.closed = false;
    this.seq = 0;
    this.zoom = 1;
    this.offset = {x:0,y:0};
    this.manual = new Map();
    const root = this.contentEl;
    root.replaceChildren();
    root.classList.add('tng');
    const bar = el(root,'div','tng-bar');
    setIcon(el(bar,'span','tng-logo'),'network');
    el(bar,'strong','','Task graph');
    this.search = el(bar,'input');
    this.search.type = 'search';
    this.search.placeholder = 'Find task';
    this.filter = el(bar,'select');
    for (const name of ['All tasks','Open','Blocked','Completed']) el(this.filter,'option','',name);
    this.search.oninput = this.filter.onchange = () => this.draw(true);
    button(bar,'Refresh',()=>this.refresh(true),'refresh-cw',true);
    button(bar,'Task',()=>this.create(),'plus').classList.add('mod-cta');
    const stage = this.stage = el(root,'div','tng-stage');
    stage.tabIndex = 0;
    this.world = el(stage,'div','tng-world');
    this.hint = el(stage,'div','tng-hint');
    const legend = el(stage,'div','tng-legend');
    el(legend,'span','','Subtask');
    el(legend,'span','','Blocks');
    const controls = el(stage,'div','tng-controls');
    button(controls,'Zoom out',()=>this.scale(.8),'minus',true);
    this.percent = button(controls,'100%',()=>this.scale(1/this.zoom));
    button(controls,'Zoom in',()=>this.scale(1.25),'plus',true);
    button(controls,'Fit graph',()=>this.fit(),'maximize',true);
    this.bindCanvas();
    const queue = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(()=>this.refresh(),350);
    };
    this.registerEvent(this.app.metadataCache.on('changed',queue));
    for (const name of ['rename','delete']) this.registerEvent(this.app.vault.on(name,queue));
    this.app.workspace.onLayoutReady(()=>{ if (!this.closed) this.refresh(true); });
  }
  async onClose() { this.closed = true; clearTimeout(this.timer); this.seq++; }
  async refresh(fit=false) {
    const seq = ++this.seq;
    try {
      if (!this.tn?.cacheManager?.getAllTasks) throw Error('Enable TaskNotes, then refresh.');
      const tasks = await this.tn.cacheManager.getAllTasks();
      if (seq !== this.seq) return;
      this.data = graph(tasks.filter(t=>!t.archived),this.resolve.bind(this));
      if (!this.data.nodes.has(this.selected)) this.clear();
      this.draw(fit || !this.fitted);
    } catch (e) {
      if (seq !== this.seq) return;
      this.data = null;
      this.world.replaceChildren();
      this.hint.textContent = e.message;
    }
  }
  clear() { this.selected = this.linking = null; }
  done(t) { return this.tn.statusManager.isCompletedStatus(t.status); }
  statusCycle() {
    const statuses = this.tn.settings.customStatuses || [];
    const sequence = ['open','in-progress','done'].map(key=>
      statuses.find(s=>s.id===key) || statuses.find(s=>s.value===key));
    return sequence.every(s=>s?.value) ? sequence : null;
  }
  nextStatus(task,cycle) {
    if (!cycle) return null;
    const index = cycle.findIndex(s=>s.value===task.status);
    return cycle[(index+1)%cycle.length];
  }
  cycleStatus(path) {
    return this.write(path,task=>{
      const next = this.nextStatus(task,this.statusCycle());
      return next ? this.tn.updateTaskProperty(task,'status',next.value) : this.tn.toggleTaskStatus(task);
    });
  }
  draw(fit=false) {
    if (!this.data) return;
    const {nodes,edges} = this.data;
    const q = this.search.value.trim().toLowerCase();
    const matches = [...nodes.keys()].filter(p=>title(nodes.get(p)).toLowerCase().includes(q));
    const related = q ? new Set() : null;
    if (q) for (const p of matches) {
      if (!related.has(p)) for (const path of reach(p,edges,true)) related.add(path);
    }
    const blocked = new Map();
    for (const {a,b,kind} of edges) {
      if (kind!=='blockedBy' || this.done(nodes.get(a))) continue;
      if (!blocked.has(b)) blocked.set(b,[]);
      blocked.get(b).push(title(nodes.get(a)));
    }
    const visible = new Set([...nodes.keys()].filter(p=>{
      if (related && !related.has(p)) return false;
      const done = this.done(nodes.get(p));
      return [true,!done,!done && blocked.has(p),done][this.filter.selectedIndex];
    }));
    if (!visible.has(this.selected)) this.clear();
    const links = edges.filter(e=>visible.has(e.a) && visible.has(e.b));
    this.positions = layout(visible,links);
    for (const [p,v] of this.manual) if (visible.has(p)) this.positions.set(p,v);
    this.world.replaceChildren();
    this.hint.textContent = !visible.size ? 'No matching tasks' : this.linking ? 'Select the task blocked by “'+title(nodes.get(this.selected))+'” · Esc to cancel' : '';
    const layer = svg(this.world,'svg',{width:1,height:1});
    const id = this.markerId ||= 'tng-'+Math.random().toString(36).slice(2);
    const marker = svg(svg(layer,'defs',{}),'marker',{id,markerWidth:7,markerHeight:7,refX:6,refY:3,orient:'auto'});
    svg(marker,'path',{d:'M0 0 L6 3 L0 6 Z',fill:'var(--tng-gold)'});
    this.lines = links.map(e=>{
      const attrs = {fill:'none',stroke:'var(--text-faint)','stroke-width':2};
      if (e.kind==='blockedBy') Object.assign(attrs,{stroke:'var(--tng-gold)','stroke-dasharray':'6 5','marker-end':'url(#'+id+')'});
      return {...e,line:svg(layer,'path',attrs)};
    });
    this.redrawLines();
    const cycle = this.statusCycle();
    for (const [p,v] of this.positions) {
      const t = nodes.get(p), done = this.done(t);
      const card = el(this.world,'div','tng-card');
      card.dataset.path = p;
      const color = this.app.metadataCache.getCache?.(p)?.frontmatter?.taskGraphColor;
      this.paint(card,color);
      card.style.left = v.x+'px';
      card.style.top = v.y+'px';
      card.classList.toggle('selected',p===this.selected);
      card.classList.toggle('match',!!q && matches.includes(p));
      const status = button(card,'Change status',()=>this.cycleStatus(p),done?'check':null,true);
      status.className = 'tng-status';
      const next = this.nextStatus(t,cycle);
      status.title = next ? t.status+' → '+(next.label || next.value) : t.status;
      status.setAttribute('aria-label','Change status: '+status.title);
      if (done) status.classList.add('done');
      else {
        status.style.setProperty('--state',this.tn.statusManager.getStatusConfig(t.status)?.color || 'var(--text-muted)');
        if (t.status===(cycle?.[1].value || 'in-progress')) status.classList.add('in-progress');
      }
      const body = el(card,'div','tng-body');
      const name = el(body,'div','tng-name',title(t));
      name.dir = 'auto';
      card.title = title(t)+' · '+t.status+'\n'+p;
      this.properties(body,t);
      if (blocked.has(p) && !done) {
        const blockers = blocked.get(p);
        const flag = el(body,'small','tng-blockers');
        flag.title = 'Blocked by '+blockers.join(', ');
        card.title += '\n'+flag.title;
        setIcon(el(flag,'span'),'lock-keyhole');
        el(flag,'span','','Blocked by');
        el(flag,'b','',blockers[0]).dir = 'auto';
        if (blockers.length>1) el(flag,'span','','+'+(blockers.length-1));
      }
      if (p===this.selected && !this.linking) this.toolbar(card,t);
    }
    if (fit) this.fit();
  }
  properties(body,t) {
    const settings = this.tn.settings;
    const fm = this.app.metadataCache.getCache?.(t.path)?.frontmatter;
    // TaskNotes can supply a fallback priority even when the note omits it.
    const raw = fm ? fm[settings.fieldMapping?.priority || 'priority'] : t.priority;
    const priority = settings.customPriorities?.find(p=>p.value===raw);
    const showPriority = raw && raw!=='none' && priority?.id!=='none';
    const due = String(t.due || '').match(/^(\d{4})-(\d\d)-(\d\d)/);
    if (!showPriority && !due) return;
    const row = el(body,'div','tng-meta');
    if (showPriority) {
      const label = priority?.label || String(raw);
      const item = el(row,'span','tng-priority');
      item.title = 'Priority · '+label;
      const icon = el(item,'span');
      icon.style.color = priority?.color || 'var(--text-muted)';
      setIcon(icon,'flag');
      el(item,'span','',label).dir = 'auto';
    }
    if (due) {
      const item = el(row,'span','tng-due');
      item.title = 'Due · '+t.due;
      setIcon(el(item,'span'),'calendar-days');
      const date = new Date(+due[1],+due[2]-1,+due[3]);
      const year = date.getFullYear()===new Date().getFullYear() ? undefined : 'numeric';
      el(item,'time','',date.toLocaleDateString('en-GB',{month:'short',day:'numeric',year})).dateTime = due[0];
    }
  }
  redrawLines() {
    for (const e of this.lines) e.line.setAttribute('d',curve(this.positions.get(e.a),this.positions.get(e.b)));
  }
  paint(card,color) {
    card.classList.toggle('tng-colored',COLORS.has(color));
    if (COLORS.has(color)) card.style.setProperty('--card-tint',COLORS.get(color));
    else card.style.removeProperty('--card-tint');
  }
  palette(bar,card,t) {
    bar.replaceChildren();
    bar.classList.add('tng-palette');
    const close = ()=>{
      bar.remove();
      this.toolbar(card,t);
    };
    const save = async color=>{
      if (this.busy) return;
      const file = this.app.vault.getAbstractFileByPath(t.path);
      if (!file) throw Error('Task no longer available.');
      this.busy = true;
      try {
        await this.app.fileManager.processFrontMatter(file,fm=>{
          if (fm.taskGraphColor != null && !COLORS.has(fm.taskGraphColor))
            throw Error('This note has a custom taskGraphColor value. Clear it in Properties first.');
          if (color) fm.taskGraphColor = color;
          else delete fm.taskGraphColor;
        });
        this.paint(card,color);
        close();
      } finally { this.busy = false; }
    };
    const current = card.style.getPropertyValue('--card-tint');
    for (const [label,hex] of COLORS) {
      const swatch = button(bar,label,()=>save(label),current===hex?'check':null,true);
      swatch.className = 'tng-swatch';
      swatch.style.setProperty('--swatch',hex);
      swatch.setAttribute('aria-pressed',String(current===hex));
    }
    button(bar,'Clear color',()=>save(null),'eraser',true);
    button(bar,'Close palette',close,'x',true);
  }
  toolbar(card,t) {
    const bar = el(card,'div','tng-actions');
    button(bar,'Edit',()=>this.tn.openTaskEditModal(t,()=>this.refresh()),'pencil');
    const palette = button(bar,'Card color',()=>this.palette(bar,card,t),'palette',true);
    palette.className = 'tng-color-action';
    button(bar,'Subtask',()=>this.create(t),'plus');
    button(bar,'Link',()=>{ this.linking = true; this.draw(); this.stage.focus(); },'link');
    const more = button(bar,'More',()=>{
      const menu = new Menu();
      const add = (name,fn)=>menu.addItem(i=>i.setTitle(name).onClick(()=>Promise.resolve().then(fn).catch(report)));
      add('Open note',()=>this.app.workspace.openLinkText(t.path,'',true));
      for (const s of this.tn.settings.customStatuses || []) {
        if (s.value!==t.status) add('Status · '+s.label,()=>this.write(t.path,current=>this.tn.updateTaskProperty(current,'status',s.value)));
      }
      for (const e of this.data.edges) if (e.b===t.path && e.kind==='blockedBy') {
        add('Remove prerequisite · '+title(this.data.nodes.get(e.a)),()=>this.changeLink(e.a,e.b,true));
      }
      add('Reset layout',()=>{ this.manual.clear(); this.draw(true); });
      const rect = more.getBoundingClientRect();
      menu.showAtPosition({x:rect.left,y:rect.bottom});
    },'ellipsis',true);
  }
  create(parent) {
    if (!this.tn) throw Error('Enable TaskNotes first.');
    const values = parent ? {projects:['[['+parent.path.replace(/\.md$/,'')+']]']} : {};
    this.tn.openTaskCreationModal(values);
  }
  async write(path,fn) {
    if (this.busy) return;
    this.busy = true;
    try {
      const t = await this.tn.cacheManager.getTaskInfo(path);
      if (!t) throw Error('Task no longer available.');
      await fn(t);
      await this.refresh();
    } finally { this.busy = false; }
  }
  async changeLink(a,b,remove=false) {
    this.linking = false;
    this.draw();
    if (a===b) return;
    await this.write(b,async t=>{
      const current = list(t.blockedBy);
      const rest = current.filter(item=>this.resolve(linkPath(item),b)!==a);
      if (remove) {
        if (rest.length!==current.length) await this.tn.updateTaskProperty(t,'blockedBy',rest);
        return;
      }
      if (rest.length!==current.length) throw Error('These tasks are already linked.');
      const tasks = await this.tn.cacheManager.getAllTasks();
      const {nodes,edges} = graph(tasks,this.resolve.bind(this));
      if (!nodes.has(a)) throw Error('Prerequisite no longer available.');
      if (reach(b,edges.filter(e=>e.kind==='blockedBy')).has(a)) throw Error('That would create a dependency cycle.');
      const file = this.app.vault.getAbstractFileByPath(a);
      const uid = this.tn.settings.useFrontmatterMarkdownLinks
        ? this.app.fileManager.generateMarkdownLink(file,b)
        : '[['+file.path.replace(/\.md$/,'')+']]';
      await this.tn.updateTaskProperty(t,'blockedBy',[...current,{uid,reltype:'FINISHTOSTART'}]);
    });
  }
  fit() {
    const pts = [...(this.positions?.values() || [])];
    if (!pts.length || !this.stage.clientWidth || !this.stage.clientHeight) return;
    const minX = Math.min(...pts.map(v=>v.x)), minY = Math.min(...pts.map(v=>v.y));
    const w = Math.max(...pts.map(v=>v.x))-minX+W, h = Math.max(...pts.map(v=>v.y))-minY+H;
    this.zoom = Math.max(.12,Math.min(1.25,this.stage.clientWidth/(w+144),this.stage.clientHeight/(h+170)));
    this.offset = {x:(this.stage.clientWidth-w*this.zoom)/2-minX*this.zoom,y:(this.stage.clientHeight-h*this.zoom)/2-minY*this.zoom};
    this.fitted = true;
    this.transform();
  }
  onResize() { if (this.stage && !this.fitted) this.fit(); }
  transform() {
    this.world.style.transform = 'translate('+this.offset.x+'px,'+this.offset.y+'px) scale('+this.zoom+')';
    this.percent.textContent = Math.round(this.zoom*100)+'%';
  }
  scale(factor,x=this.stage.clientWidth/2,y=this.stage.clientHeight/2) {
    const z = Math.max(.12,Math.min(2.5,this.zoom*factor));
    this.offset = {x:x+(this.offset.x-x)*z/this.zoom,y:y+(this.offset.y-y)*z/this.zoom};
    this.zoom = z;
    this.transform();
  }
  bindCanvas() {
    const s = this.stage;
    s.onwheel = e=>{
      e.preventDefault();
      const r = s.getBoundingClientRect();
      this.scale(Math.exp(-e.deltaY*.002),e.clientX-r.left,e.clientY-r.top);
    };
    s.onkeydown = e=>{ if (e.key==='Escape') { this.clear(); this.draw(); } };
    let drag;
    s.onpointerdown = e=>{
      if (e.button!==0 || e.target.closest('button,.tng-actions,.tng-controls')) return;
      const card = e.target.closest('.tng-card'), path = card?.dataset.path;
      s.focus();
      s.setPointerCapture(e.pointerId);
      drag = {card,path,startX:e.clientX,startY:e.clientY,origin:path?this.positions.get(path):this.offset};
    };
    s.onpointermove = e=>{
      if (!drag) return;
      const {card,path,origin,startX,startY} = drag;
      const dx=e.clientX-startX, dy=e.clientY-startY;
      if (!drag.moved && Math.hypot(dx,dy)<4) return;
      drag.moved = true;
      if (!card) {
        this.offset = {x:origin.x+dx,y:origin.y+dy};
        this.transform();
      } else {
        const pos = {x:origin.x+dx/this.zoom,y:origin.y+dy/this.zoom};
        this.manual.set(path,pos);
        this.positions.set(path,pos);
        card.style.left = pos.x+'px';
        card.style.top = pos.y+'px';
        this.redrawLines();
      }
    };
    s.onlostpointercapture = s.onpointercancel = ()=>{ drag = null; };
    s.onpointerup = ()=>{
      if (!drag) return;
      const {moved,path} = drag;
      drag = null;
      if (moved) return;
      if (this.linking && path) return this.changeLink(this.selected,path).catch(report);
      this.clear();
      this.selected = path;
      this.draw();
    };
  }
}

module.exports = class TaskGraph extends Plugin {
  onload() {
    this.registerView(TYPE,leaf=>new GraphView(leaf));
    const open = async()=>{
      const ws = this.app.workspace;
      let leaf = ws.getLeavesOfType(TYPE)[0];
      if (!leaf) {
        leaf = ws.getLeaf('tab');
        await leaf.setViewState({type:TYPE,active:true});
      }
      await ws.revealLeaf(leaf);
    };
    this.addRibbonIcon('network','Open task graph',open);
    this.addCommand({id:'open',name:'Open task graph',callback:open});
  }
};
