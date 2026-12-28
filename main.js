const { Plugin, ItemView, Notice, Menu, setIcon } = require('obsidian');
const TYPE = 'tasknotes-graph';
const isHex = value=>typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value);
const COLORS = new Map([
  ['Rose','#f36b89'],['Orange','#f48b49'],['Gold','#e9ba36'],['Green','#49bf82'],
  ['Teal','#28b7bc'],['Blue','#539dfa'],['Violet','#a781fa'],['Pink','#e67bc8']
]);
const W = 246, H = 80, DX = 330, DY = 164;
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
    const saved = await this.plugin.loadData() || {};
    this.manual = new Map(saved.positions || []);
    this.groups = saved.groups || [];
    this.knownLinks = saved.links;
    this.detached = new Set(saved.detached || []);
    this.picked = new Set();
    this.focusPath = this.focusSet = this.previousView = null;
    this.depth = 2;
    this.selecting = this.fitted = false;
    this.clear();
    this.saving = Promise.resolve();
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
    for (const name of ['All tasks','Open','Ready to start','Blocked','Completed']) el(this.filter,'option','',name);
    this.search.oninput = this.filter.onchange = () => this.draw(true);
    this.selectMode = button(bar,'Select',()=>{
      this.selecting = !this.selecting;
      this.selectMode.setAttribute('aria-pressed',String(this.selecting));
      this.stage.classList.toggle('selecting',this.selecting);
      this.stage.focus();
    },'box-select');
    this.selectMode.title = 'Select cards or drag a box · Shift for multiple';
    button(bar,'Refresh',()=>this.refresh(true),'refresh-cw',true);
    button(bar,'Task',()=>this.create(),'plus').classList.add('mod-cta');
    this.focusBar = el(root,'div','tng-focus-bar');
    this.focusBar.onkeydown = e=>{ if (e.key==='Escape') this.exitFocus(); };
    const stage = this.stage = el(root,'div','tng-stage');
    stage.tabIndex = 0;
    this.world = el(stage,'div','tng-world');
    this.batch = el(stage,'div','tng-batch');
    this.hint = el(stage,'div','tng-hint');
    const legend = this.legend = el(stage,'div','tng-legend');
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
    const remap = (old,path)=>{
      if (!old || old===path) return;
      let changed = false;
      if (this.detached.delete(old)) {
        if (path) this.detached.add(path);
        changed = true;
      }
      if (this.knownLinks) this.knownLinks = this.knownLinks.map(([a,b,k])=>
        [a===old?path:a,b===old?path:b,k]).filter(([a,b])=>a && b);
      if (this.manual.has(old)) {
        if (path) this.manual.set(path,this.manual.get(old));
        this.manual.delete(old);
        changed = true;
      }
      for (const group of this.groups) if (group.paths.includes(old)) {
        group.paths = group.paths.map(p=>p===old?path:p).filter(Boolean);
        changed = true;
      }
      this.groups = this.groups.filter(g=>g.paths.length>0);
      if (changed) this.persist();
      queue();
    };
    this.registerEvent(this.app.vault.on('rename',(file,old)=>remap(old,file.path)));
    this.registerEvent(this.app.vault.on('delete',file=>remap(file.path,null)));
    this.app.workspace.onLayoutReady(()=>{ if (!this.closed) this.refresh(true); });
  }
  async onClose() { this.stopDrag?.(); this.closed = true; clearTimeout(this.timer); this.seq++; }
  async refresh(fit=false) {
    const seq = ++this.seq;
    try {
      if (!this.tn?.cacheManager?.getAllTasks) throw Error('Enable TaskNotes, then refresh.');
      const tasks = await this.tn.cacheManager.getAllTasks();
      if (seq !== this.seq) return;
      this.data = graph(tasks.filter(t=>!t.archived),this.resolve.bind(this));
      // Check the complete TaskNotes cache before search, filters or group folding.
      const all = new Map(tasks.map(t=>[t.path,t]));
      this.ready = new Set();
      for (const [path,task] of this.data.nodes) {
        if (this.done(task)) continue;
        const ready = list(task.blockedBy).every(entry=>{
          const name = linkPath(entry);
          const prerequisite = name && all.get(this.resolve(name,path));
          return prerequisite && this.done(prerequisite);
        });
        if (ready) this.ready.add(path);
      }
      this.inheritGroups();
      if (this.selected && !this.data.nodes.has(this.selected)) this.clear();
      this.draw(fit || !this.fitted);
    } catch (e) {
      if (seq !== this.seq) return;
      this.data = null;
      this.world.replaceChildren();
      this.hint.textContent = e.message;
    }
  }
  clear() { this.editingGroup = this.selected = this.linking = null; this.picked.clear(); }
  inheritGroups() {
    // Snapshot relationships before filters so opening a filter never adds members.
    const {nodes,edges} = this.data;
    const key = link=>JSON.stringify(link);
    const links = edges.map(({a,b,kind})=>[a,b,kind]);
    const prior = new Set((this.knownLinks || []).map(key));
    const fresh = this.knownLinks ? links.filter(l=>!prior.has(key(l))) : [];
    // Preserve known edges during a partial cache load or while an endpoint is archived.
    for (const old of this.knownLinks || []) {
      if (!nodes.has(old[0]) || !nodes.has(old[1])) links.push(old);
    }
    const changed = !this.knownLinks || fresh.length || links.length!==prior.size;
    this.knownLinks = links;
    if (!changed || !this.groups.length) return;
    const owners = new Map();
    for (const group of this.groups) for (const p of group.paths) owners.set(p,group);
    const occupied = layout([...nodes.keys()],edges);
    for (const [p,v] of this.manual) occupied.set(p,v);
    // Apply new edges in waves so a batch of nested tasks works in any file order.
    let added = true;
    while (added) {
      added = false;
      const candidates = new Map();
      const offer = (from,to,direction)=>{
        const group = owners.get(from);
        if (!group || owners.has(to) || this.detached.has(to)) return;
        const previous = candidates.get(to);
        if (!previous) candidates.set(to,{group,from,direction});
        else if (previous.group!==group) previous.conflict = true;
      };
      for (const [a,b,kind] of fresh) {
        offer(a,b,1);
        if (kind==='blockedBy') offer(b,a,-1);
      }
      for (const [p,{group,from,direction,conflict}] of candidates) {
        if (conflict) continue;
        owners.set(p,group);
        group.paths.push(p);
        added = true;
        const anchor = occupied.get(from);
        const point = {x:anchor.x+direction*DX,y:anchor.y};
        occupied.delete(p);
        while ([...occupied.values()].some(v=>Math.abs(v.x-point.x)<W+24 && Math.abs(v.y-point.y)<H+48)) point.y+=DY;
        occupied.set(p,point);
        this.manual.set(p,point);
      }
    }
    this.persist();
  }
  detach(paths) {
    for (const p of paths) {
      if (!this.groups.some(g=>g.paths.includes(p))) continue;
      this.detached.add(p);
      for (const g of this.groups) g.paths = g.paths.filter(member=>member!==p);
    }
    this.groups = this.groups.filter(g=>g.paths.length);
    this.clear();
    this.draw();
    return this.persist();
  }
  persist() {
    const data = {links:this.knownLinks,detached:[...this.detached],positions:[...this.manual],groups:this.groups.map(g=>({...g,paths:[...g.paths]}))};
    this.saving = this.saving.then(()=>this.plugin.saveData(data)).catch(report);
    return this.saving;
  }
  selectMany(paths) {
    this.clear();
    this.picked = new Set(paths);
    this.draw();
  }
  groupControls() {
    this.batch.replaceChildren();
    const editing = this.editingGroup;
    if (!editing && !this.picked.size) return;
    const groups = editing ? [editing] : this.groups.filter(g=>g.paths.some(p=>this.picked.has(p)));
    const exact = !!editing || (groups.length===1 && groups[0].paths.length===this.picked.size && groups[0].paths.every(p=>this.picked.has(p)));
    el(this.batch,'span','',editing?'Group':this.picked.size+' selected');
    if (this.picked.size>1 || exact) {
      const field = el(this.batch,'input');
      field.placeholder = 'Group name';
      field.maxLength = 60;
      field.dir = 'auto';
      if (exact) field.value = groups[0].name;
      const colorLabel = el(this.batch,'label','tng-custom');
      const picker = el(colorLabel,'input');
      picker.type = 'color';
      picker.setAttribute('aria-label','Group color');
      picker.title = 'Group color';
      el(colorLabel,'span','','Color');
      const target = exact ? groups[0] : null;
      let color = isHex(target?.color) ? target.color : null;
      picker.value = color || '#9567ee';
      const recolor = value=>{
        color = value;
        if (!target) return;
        const frame = this.world.querySelector('[data-group="'+this.groups.indexOf(target)+'"]')?.parentElement;
        if (value) frame?.style.setProperty('--group-color',value);
        else frame?.style.removeProperty('--group-color');
      };
      const commitColor = ()=>{
        if (!target) return;
        if (color) target.color = color;
        else delete target.color;
        this.persist();
      };
      picker.oninput = ()=>recolor(picker.value);
      picker.onchange = ()=>{ recolor(picker.value); commitColor(); };
      button(this.batch,'Reset group color',()=>{
        picker.value='#9567ee';
        recolor(null);
        commitColor();
      },'rotate-ccw',true);
      const save = button(this.batch,exact?'Rename':groups.length?'Regroup':'Group',()=>{
        const name = field.value.trim() || 'Group '+(this.groups.length+1);
        if (exact) groups[0].name = name;
        else {
          for (const g of groups) g.paths = g.paths.filter(p=>!this.picked.has(p));
          this.groups = this.groups.filter(g=>g.paths.length>0);
          for (const p of this.picked) this.detached.delete(p);
          this.groups.push({name,color,paths:[...this.picked]});
          for (const p of this.picked) this.manual.set(p,this.positions.get(p));
        }
        this.clear(); this.draw(); return this.persist();
      },'group');
      field.onkeydown = e=>{ if (e.key==='Enter' && !e.isComposing) save.click(); };
    }
    if (groups.length) button(this.batch,exact?'Ungroup':'Detach',()=>{
      if (editing) this.groups = this.groups.filter(g=>g!==editing);
      else return this.detach([...this.picked]);
      this.groups = this.groups.filter(g=>g.paths.length>0);
      this.clear(); this.draw(); return this.persist();
    });
    button(this.batch,'Deselect',()=>{ this.clear(); this.draw(); },'x',true);
  }
  toggleGroup(group) {
    group.collapsed = !group.collapsed;
    this.clear();
    this.draw();
    return this.persist();
  }
  // Keep the unfolded positions intact. Only the displayed endpoints are merged.
  foldGroups(visible,links,blocked,matches) {
    this.folded = new Map();
    this.summaries = new Map();
    this.memberPositions = new Map(this.positions);
    for (const [i,g] of this.groups.entries()) {
      if (!g.collapsed || g.paths.some(p=>this.focusSet?.has(p))) continue;
      const paths = g.paths.filter(p=>visible.has(p));
      if (!paths.length) continue;
      const pt = paths.map(p=>this.positions.get(p)).sort((a,b)=>a.y-b.y || a.x-b.x)[0];
      const open = paths.filter(p=>!this.done(this.data.nodes.get(p)));
      const waiting = open.filter(p=>blocked.has(p)).length;
      const card = el(this.world,'div','tng-summary');
      card.dataset.group = String(i);
      if (this.focusPath) card.classList.add('tng-muted');
      if (isHex(g.color)) card.style.setProperty('--group-color',g.color);
      card.style.left = pt.x+'px';
      card.style.top = pt.y+'px';
      card.title = g.name+' · '+paths.length+' tasks · Drag to move';
      card.classList.toggle('match',paths.some(p=>matches.has(p)));
      button(card,'Expand '+g.name,()=>this.toggleGroup(g),'chevron-right',true);
      const body = el(card,'div','tng-body');
      el(body,'div','tng-name',g.name).dir = 'auto';
      const counts = el(body,'div','tng-counts');
      el(counts,'span','',open.length+' open');
      el(counts,'span',waiting?'tng-waiting':'',waiting+' blocked');
      el(counts,'span','',(paths.length-open.length)+' done');
      const progress = el(body,'div','tng-progress');
      el(progress,'div').style.width = (100*(paths.length-open.length)/paths.length)+'%';
      for (const p of paths) {
        this.folded.set(p,g);
        this.positions.delete(p);
      }
      this.summaries.set(g,card);
      this.positions.set(g,pt);
    }
    const seen = new Set(), result = [];
    for (const link of links) {
      const a = this.folded.get(link.a) || link.a, b = this.folded.get(link.b) || link.b;
      if (a===b) continue;
      const key = JSON.stringify([typeof a==='string'?a:this.groups.indexOf(a),
        typeof b==='string'?b:this.groups.indexOf(b),link.kind]);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({a,b,kind:link.kind});
    }
    return result;
  }
  frames(exclude) {
    if (this.focusPath) return;
    for (const [i,g] of this.groups.entries()) {
      if (g.collapsed) continue;
      const pts = g.paths.filter(p=>!exclude?.has(p)).map(p=>this.positions.get(p)).filter(Boolean);
      if (!pts.length) continue;
      const frame = el(this.world,'div','tng-frame');
      if (isHex(g.color)) frame.style.setProperty('--group-color',g.color);
      button(frame,'Collapse '+g.name,()=>this.toggleGroup(g),'chevron-down',true).className = 'tng-fold';
      const label = el(frame,'div','tng-group-name',g.name+' · '+pts.length);
      label.dataset.group = String(i);
      label.dir = 'auto';
      label.title = 'Drag group · Click to manage';
      const xs = pts.map(v=>v.x), ys = pts.map(v=>v.y);
      const left = Math.min(...xs), top = Math.min(...ys);
      Object.assign(frame.style,{left:left-16+'px',top:top-40+'px',
        width:Math.max(...xs)-left+W+32+'px',height:Math.max(...ys)-top+H+56+'px'});
    }
  }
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
  focusTask(path) {
    if (!this.focusPath) this.previousView = {zoom:this.zoom,offset:{...this.offset}};
    this.clear();
    if (this.selecting) this.selectMode.click();
    this.focusPath = path;
    this.draw(true);
    this.stage.focus();
  }
  exitFocus() {
    if (!this.focusPath) return;
    this.focusPath = null;
    this.clear();
    Object.assign(this,this.previousView);
    this.draw();
    this.transform();
    this.stage.focus();
  }
  focusControls(nodes,edges) {
    const bar = this.focusBar;
    bar.replaceChildren();
    this.focusSet = null;
    const root = this.focusPath;
    this.search.disabled = this.filter.disabled = this.selectMode.disabled = !!root;
    this.legend.style.display = root?'none':'';
    if (!root) return;
    const upstream = new Map(), downstream = new Map();
    const add = (map,a,b)=>{
      if (!map.has(a)) map.set(a,[]);
      map.get(a).push(b);
    };
    for (const {a,b,kind} of edges) if (kind==='blockedBy') {
      add(upstream,b,a);
      add(downstream,a,b);
    }
    const walk = graph=>{
      const distance = new Map([[root,0]]);
      for (const [path,step] of distance) {
        if (step>=this.depth) continue;
        for (const next of graph.get(path) || []) {
          if (!distance.has(next)) distance.set(next,step+1);
        }
      }
      distance.delete(root);
      return distance;
    };
    this.before = walk(upstream);
    this.after = walk(downstream);
    this.focusSet = new Set([root,...this.before.keys(),...this.after.keys()]);
    const name = el(bar,'strong','',title(nodes.get(root)));
    name.dir = 'auto';
    name.title = title(nodes.get(root));
    el(bar,'span','tng-before',this.before.size+(this.before.size===1?' prerequisite':' prerequisites'));
    el(bar,'span','tng-after',this.after.size+(this.after.size===1?' dependent':' dependents'));
    if (this.focusSet.size===1) el(bar,'span','','No dependency links');
    const depth = el(bar,'select');
    depth.setAttribute('aria-label','Dependency depth');
    for (const n of [1,2,3,Infinity]) {
      const opt = el(depth,'option','',n===Infinity?'All levels':n===1?'1 level':n+' levels');
      opt.value = String(n);
      opt.selected = n===this.depth;
    }
    depth.onchange = ()=>{ this.depth=Number(depth.value); this.draw(true); this.stage.focus(); };
    button(bar,'Exit focus',()=>this.exitFocus(),'x');
  }
  draw(fit=false) {
    if (!this.data) return;
    const {nodes,edges} = this.data;
    if (this.focusPath && !nodes.has(this.focusPath)) return this.exitFocus();
    this.focusControls(nodes,edges);
    const q = this.focusPath ? '' : this.search.value.trim().toLowerCase();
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
      if (this.focusPath) return true;
      if (related && !related.has(p)) return false;
      const done = this.done(nodes.get(p));
      switch (this.filter.value) {
        case 'Open': return !done;
        case 'Ready to start': return this.ready.has(p);
        case 'Blocked': return !done && blocked.has(p);
        case 'Completed': return done;
        default: return true;
      }
    }));
    if (this.selected && !visible.has(this.selected)) this.clear();
    for (const p of this.picked) if (!visible.has(p)) this.picked.delete(p);
    if (!this.groups.includes(this.editingGroup) || !this.editingGroup?.paths.some(p=>visible.has(p))) this.editingGroup = null;
    this.groupControls();
    const links = edges.filter(e=>visible.has(e.a) && visible.has(e.b));
    this.positions = layout(visible,links);
    for (const [p,v] of this.manual) if (visible.has(p)) this.positions.set(p,v);
    this.world.replaceChildren();
    const displayed = this.foldGroups(visible,links,blocked,new Set(q?matches:[]));
    this.frames();
    this.hint.textContent = !visible.size ? 'No matching tasks' : this.linking ? 'Select the task blocked by “'+title(nodes.get(this.selected))+'” · Esc to cancel' : '';
    const layer = svg(this.world,'svg',{width:1,height:1});
    const id = this.markerId ||= 'tng-'+Math.random().toString(36).slice(2);
    const marker = svg(svg(layer,'defs',{}),'marker',{id,markerWidth:7,markerHeight:7,refX:6,refY:3,orient:'auto'});
    svg(marker,'path',{d:'M0 0 L6 3 L0 6 Z',fill:'var(--tng-gold)'});
    const blueId = id+'-blue';
    if (this.focusPath) {
      const blue = marker.cloneNode(true);
      blue.id = blueId;
      blue.firstChild.setAttribute('fill','var(--tng-blue)');
      marker.parentElement.append(blue);
    }
    this.lines = displayed.map(e=>{
      const attrs = {fill:'none',stroke:'var(--text-faint)','stroke-width':2};
      if (e.kind==='blockedBy') Object.assign(attrs,{stroke:'var(--tng-gold)','stroke-dasharray':'6 5','marker-end':'url(#'+id+')'});
      if (this.focusSet) {
        const relevant = e.kind==='blockedBy' && this.focusSet.has(e.a) && this.focusSet.has(e.b);
        if (!relevant) attrs.opacity = .08;
        else {
          attrs['stroke-width'] = 2.5;
          if (this.after.has(e.b)) Object.assign(attrs,{stroke:'var(--tng-blue)','marker-end':'url(#'+blueId+')'});
        }
      }
      return {...e,line:svg(layer,'path',attrs)};
    });
    this.redrawLines();
    const cycle = this.statusCycle();
    for (const [p,v] of this.positions) {
      if (this.summaries.has(p)) continue;
      const t = nodes.get(p), done = this.done(t);
      const card = el(this.world,'div','tng-card');
      card.dataset.path = p;
      if (this.focusSet) card.classList.add(p===this.focusPath?'tng-root':
        this.before.has(p)?'tng-before':this.after.has(p)?'tng-after':'tng-muted');
      const color = this.app.metadataCache.getCache?.(p)?.frontmatter?.taskGraphColor;
      this.paint(card,color,t);
      card.style.left = v.x+'px';
      card.style.top = v.y+'px';
      card.classList.toggle('selected',p===this.selected || this.picked.has(p));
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
  paint(card,color,t) {
    const auto = color==='auto';
    const active = t.status===(this.statusCycle()?.[1].value || 'in-progress');
    const tint = auto ? (this.done(t)?'#49bf82':active?'#539dfa':'#939ba8')
      : isHex(color) ? color : COLORS.get(color);
    card.dataset.color = tint ? color : '';
    card.classList.toggle('tng-colored',!!tint);
    if (tint) card.style.setProperty('--card-tint',tint);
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
          if (fm.taskGraphColor != null && fm.taskGraphColor!=='auto' &&
              !isHex(fm.taskGraphColor) && !COLORS.has(fm.taskGraphColor))
            throw Error('This note has a custom taskGraphColor value. Clear it in Properties first.');
          if (color) fm.taskGraphColor = color;
          else delete fm.taskGraphColor;
        });
        this.paint(card,color,t);
        close();
      } finally { this.busy = false; }
    };
    const current = card.dataset.color;
    const swatches = el(bar,'div','tng-swatches');
    for (const [label,hex] of COLORS) {
      const swatch = button(swatches,label,()=>save(label),current===label?'check':null,true);
      swatch.className = 'tng-swatch';
      swatch.style.setProperty('--swatch',hex);
      swatch.setAttribute('aria-pressed',String(current===label));
    }
    const modes = el(bar,'div','tng-modes');
    const auto = button(modes,'Auto',()=>save('auto'),'refresh-cw');
    auto.title = 'Follow task status';
    auto.setAttribute('aria-pressed',String(current==='auto'));
    const label = el(modes,'label','tng-custom');
    const picker = el(label,'input');
    picker.type = 'color';
    picker.setAttribute('aria-label','Custom color');
    picker.value = card.style.getPropertyValue('--card-tint') || '#a781fa';
    picker.onchange = ()=>save(picker.value).catch(report);
    el(label,'span','','Custom');
    button(modes,'Clear color',()=>save(null),'eraser',true);
    button(modes,'Close palette',close,'x',true);
  }
  toolbar(card,t) {
    const bar = el(card,'div','tng-actions');
    button(bar,'Focus dependencies',()=>this.focusTask(t.path),'scan-eye',true);
    button(bar,'Edit',()=>this.tn.openTaskEditModal(t,()=>this.refresh()),'pencil');
    const palette = button(bar,'Card color',()=>this.palette(bar,card,t),'palette',true);
    palette.className = 'tng-color-action';
    button(bar,'Subtask',()=>this.create(t),'plus');
    button(bar,'Link',()=>{ this.linking = true; this.draw(); this.stage.focus(); },'link');
    const more = button(bar,'More',()=>{
      const menu = new Menu();
      const add = (name,fn)=>menu.addItem(i=>i.setTitle(name).onClick(()=>Promise.resolve().then(fn).catch(report)));
      if (this.groups.some(g=>g.paths.includes(t.path))) add('Detach from group',()=>this.detach([t.path]));
      add('Open note',()=>this.app.workspace.openLinkText(t.path,'',true));
      for (const s of this.tn.settings.customStatuses || []) {
        if (s.value!==t.status) add('Status · '+s.label,()=>this.write(t.path,current=>this.tn.updateTaskProperty(current,'status',s.value)));
      }
      for (const e of this.data.edges) if (e.b===t.path && e.kind==='blockedBy') {
        add('Remove prerequisite · '+title(this.data.nodes.get(e.a)),()=>this.changeLink(e.a,e.b,true));
      }
      add('Reset layout',()=>{ this.manual.clear(); this.draw(true); return this.persist(); });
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
    const pts = this.focusSet ? [...this.focusSet].map(p=>this.positions.get(p)).filter(Boolean)
      : [...(this.positions?.values() || [])];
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
    let drag;
    const win = s.ownerDocument.defaultView;
    // Capture can be lost when another control takes the pointer. Track the
    // active pointer at window level until release, even outside the canvas.
    const cleanup = ()=>{
      win.removeEventListener('pointermove',move,true);
      win.removeEventListener('pointerup',drop,true);
      win.removeEventListener('pointercancel',interrupt,true);
      win.removeEventListener('blur',interrupt);
      if (drag && s.hasPointerCapture(drag.id)) s.releasePointerCapture(drag.id);
    };
    const interrupt = e=>{
      if (!drag || (e?.pointerId!=null && e.pointerId!==drag.id)) return;
      cleanup();
      const last = drag;
      drag = null;
      last.box?.remove();
      if (last.moved && last.origins.size) {
        this.persist();
        if (last.detach) this.draw();
      }
    };
    this.stopDrag = interrupt;
    const cancel = ()=>{
      cleanup();
      if (drag?.moved && drag.origins.size) {
        this.manual = drag.originalManual;
        this.draw();
      }
      drag?.box?.remove();
      drag = null;
    };
    const checkDetach = alt=>{
      if (!drag?.path || !drag.moved || !drag.grouped) return;
      if (alt) drag.detach = true;
      if (!drag.detach || drag.preview) return;
      drag.preview = true;
      this.hint.textContent = 'Release to detach from group · Esc to cancel';
      for (const card of this.world.querySelectorAll('.tng-card')) {
        const path = card.dataset.path;
        if (drag.origins.has(path) && this.groups.some(g=>g.paths.includes(path))) card.classList.add('tng-detaching');
      }
      for (const frame of this.world.querySelectorAll('.tng-frame')) frame.remove();
      this.frames(drag.origins);
    };
    s.onkeydown = e=>{
      if (e.key==='Alt') checkDetach(true);
      if (e.key==='Escape') {
        if (this.focusPath && !drag && !this.linking && !this.selected) return this.exitFocus();
        cancel();
        if (this.selecting) this.selectMode.click();
        this.clear(); this.draw();
      }
    };
    s.onpointerdown = e=>{
      if (e.button!==0 || !e.isPrimary || e.target.closest('button,.tng-actions,.tng-controls,.tng-batch')) return;
      if (drag) interrupt();
      e.preventDefault();
      const path = e.target.closest('.tng-card')?.dataset.path;
      const group = this.groups[e.target.closest('.tng-group-name,.tng-summary')?.dataset.group];
      const add = !this.focusPath && (e.shiftKey || e.metaKey || e.ctrlKey);
      const multi = add || this.selecting;
      // A frame follows its members. Only the title or an explicit selection moves several.
      const paths = group ? group.paths : this.picked.has(path) ? [...this.picked] : path ? [path] : [];
      const origins = new Map(paths.map(p=>[p,this.positions.get(p) || this.memberPositions.get(p) || this.manual.get(p)]).filter(([,v])=>v));
      s.focus();
      if (s.isConnected) s.setPointerCapture(e.pointerId);
      win.addEventListener('pointermove',move,true);
      win.addEventListener('pointerup',drop,true);
      win.addEventListener('pointercancel',interrupt,true);
      win.addEventListener('blur',interrupt);
      const grouped = !!path && this.groups.some(g=>g.paths.some(p=>origins.has(p)));
      drag = {id:e.pointerId,path,group,summary:this.positions.get(group),add,multi,grouped,detach:e.altKey && grouped,origins,startX:e.clientX,startY:e.clientY,origin:this.offset};
    };
    const move = e=>{
      if (!drag || drag.id!==e.pointerId) return;
      if (e.type==='pointermove' && !(e.buttons&1)) return interrupt(e);
      const {origins,origin,startX,startY} = drag;
      const dx=e.clientX-startX, dy=e.clientY-startY;
      if (!drag.moved && Math.hypot(dx,dy)<4) return;
      if (!drag.moved && origins.size) drag.originalManual = new Map(this.manual);
      drag.moved = true;
      checkDetach(e.altKey);
      if (origins.size) {
        for (const [p,v] of origins) this.manual.set(p,{x:v.x+dx/this.zoom,y:v.y+dy/this.zoom});
        for (const card of this.world.querySelectorAll('.tng-card')) {
          const p = card.dataset.path;
          if (!origins.has(p)) continue;
          const pos = this.manual.get(p);
          this.positions.set(p,pos);
          card.style.left = pos.x+'px';
          card.style.top = pos.y+'px';
        }
        if (drag.summary) {
          const pt = {x:drag.summary.x+dx/this.zoom,y:drag.summary.y+dy/this.zoom};
          this.positions.set(drag.group,pt);
          const card = this.summaries.get(drag.group);
          card.style.left = pt.x+'px';
          card.style.top = pt.y+'px';
        }
        for (const frame of this.world.querySelectorAll('.tng-frame')) frame.remove();
        this.frames(drag.detach ? origins : null);
        this.redrawLines();
      } else if (drag.multi) {
        drag.box ||= el(s,'div','tng-marquee');
        const rect = s.getBoundingClientRect();
        Object.assign(drag.box.style,{left:Math.min(startX,e.clientX)-rect.left+'px',
          top:Math.min(startY,e.clientY)-rect.top+'px',width:Math.abs(dx)+'px',height:Math.abs(dy)+'px'});
      } else {
        this.offset = {x:origin.x+dx,y:origin.y+dy};
        this.transform();
      }
    };
    const drop = e=>{
      if (!drag || drag.id!==e.pointerId) return;
      // The final pointermove may have been coalesced before release.
      move(e);
      cleanup();
      checkDetach(e.altKey);
      if (drag.detach) this.hint.textContent = '';
      const {moved,path,group,origins,box,multi,add,detach} = drag;
      drag = null;
      if (box) {
        const r = box.getBoundingClientRect();
        box.remove();
        const paths = new Set(add ? this.picked : []);
        if (add && this.selected) paths.add(this.selected);
        for (const card of this.world.querySelectorAll('.tng-card')) {
          const b = card.getBoundingClientRect();
          if (b.left<r.right && b.right>r.left && b.top<r.bottom && b.bottom>r.top) paths.add(card.dataset.path);
        }
        return this.selectMany(paths);
      }
      if (moved && detach) {
        new Notice('Detached from group');
        return this.detach([...origins.keys()]);
      }
      if (moved) { if (origins.size) this.persist(); return; }
      if (this.focusPath && group?.collapsed) return;
      if (this.focusPath && path && !this.linking && !this.focusSet.has(path)) return this.focusTask(path);
      if (group?.collapsed) return this.toggleGroup(group);
      if (group) {
        this.clear();
        this.editingGroup = group;
        return this.draw();
      }
      if (this.linking && path) return this.changeLink(this.selected,path).catch(report);
      if (multi && path) {
        const paths = new Set(this.picked);
        if (this.selected) paths.add(this.selected);
        if (paths.has(path)) paths.delete(path); else paths.add(path);
        return this.selectMany(paths);
      }
      this.clear();
      this.selected = path;
      this.draw();
    };
  }
}

module.exports = class TaskGraph extends Plugin {
  onload() {
    this.registerView(TYPE,leaf=>{
      const view = new GraphView(leaf);
      view.plugin = this;
      return view;
    });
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
