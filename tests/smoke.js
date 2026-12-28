const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
  try {
    const page = await browser.newPage({viewport:{width:1200,height:740}});
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.setContent(`<style>body{margin:0;font:14px system-ui;--text-normal:white;--background-primary:#101014;--background-secondary:#202028;--background-modifier-border:#26262e;--background-modifier-border-hover:#555;--text-faint:#aaa;--text-muted:#ccc}main{height:100vh}button,input,select{font:inherit;background:#26262e;color:white;border:0;padding:6px;border-radius:6px}.mod-cta{background:#8656ee}</style><main></main>`);
    await page.addStyleTag({path:'styles.css'});
    await page.evaluate(()=>{
      window.module = {};
      window.notices = [];
      window.require = ()=>({
        Plugin:class {}, ItemView:class {registerEvent(){}},
        Notice:class {constructor(text){notices.push(text)}},
        Menu:class {addItem(fn){const item={setTitle(t){this.t=t;return this},onClick(f){window.options[this.t]=f}};fn(item)} showAtPosition(){}},
        setIcon:(e,i)=>e.textContent=({'scan-eye':'◎','chevron-down':'⌄','chevron-right':'›',palette:'◉',eraser:'◫',x:'×','lock-keyhole':'▣','calendar-days':'◫',flag:'⚑',check:'✓',network:'⑂',plus:'+',minus:'−',ellipsis:'…',maximize:'⛶','refresh-cw':'↻',link:'↗',pencil:'✎'})[i]
      });
    });
    await page.addScriptTag({content:fs.readFileSync('main.js','utf8')});
    await page.evaluate(async ()=>{
      window.options = {};
      const tasks = window.tasks = ['Website launch','Design','Build site','Wireframes','Final design'].map((title,i)=>({
        title,path:title+'.md',status:i===3?'done':i===4?'in-progress':'open',
        priority:['none',null,'high','none','normal'][i],
        due:[null,null,'2027-01-21T23:00:00-08:00',null,'2027-01-19'][i],
        projects:[[],['[[Website launch]]'],['[[Website launch]]'],['[[Design|Design phase]]'],['[Design](Design.md)']][i],
        blockedBy:i===2?[{uid:'Final design',reltype:'FINISHTOSTART'}]:[]
      }));
      const tn = {
        cacheManager:{getAllTasks:async()=>tasks,getTaskInfo:async p=>tasks.find(t=>t.path===p)},
        statusManager:{isCompletedStatus:s=>s==='done',getStatusConfig:s=>({color:s==='in-progress'?'#ad80ff':'#aaa'})},
        settings:{customStatuses:['none','open','in-progress','done'].map(value=>({id:value,value})),customPriorities:[{value:'high',label:'High',color:'#ff7777'},{value:'normal',label:'Normal',color:'#ffaa00'}]},
        updateTaskProperty:(t,k,v)=>{t[k]=v},toggleTaskStatus:()=>{throw Error('Unexpected two-state toggle')},
        openTaskCreationModal:v=>{window.created=v},openTaskEditModal:t=>{window.edited=t.title}
      };
      const plugin = new module.exports();
      plugin.loadData=async()=>structuredClone(window.saved);
      plugin.saveData=async data=>{window.saved=structuredClone(data)};
      plugin.registerView=(_,make)=>window.view=make({});
      plugin.addCommand=plugin.addRibbonIcon=()=>{};
      plugin.onload();
      view.leaf={id:'test'};
      view.contentEl=document.querySelector('main');
      window.notes = Object.fromEntries(tasks.map(t=>[t.path,{priority:t.priority,other:42}]));
      view.app={plugins:{getPlugin:()=>tn},metadataCache:{on(){},getCache:p=>({frontmatter:notes[p]}),getFirstLinkpathDest:p=>tasks.find(t=>[t.path,t.title].includes(p))},vault:{on(){},getAbstractFileByPath:p=>({path:p})},fileManager:{processFrontMatter:async(f,edit)=>edit(notes[f.path]),generateMarkdownLink:f=>'[['+f.path+']]'},workspace:{onLayoutReady:f=>f()}};
      await view.onOpen();
    });
    const card = name=>page.locator('[data-path="'+name+'.md"]');
    const action = text=>page.getByRole('button',{name:text,exact:true});
    assert.equal(await page.locator('.tng-card').count(),5);
    assert.equal(await page.locator('.tng-world>svg>path').count(),5);
    assert.equal((await card('Design').boundingBox()).x,(await card('Build site').boundingBox()).x);
    await card('Design').click();
    await action('Card color').click();
    assert.equal(await page.locator('.tng-swatch').count(),8);
    await page.getByLabel('Custom color').fill('#cd714e');

    await page.evaluate(()=>view.refresh());
    assert.equal(await card('Design').getAttribute('data-color'),'#cd714e');
    await action('Card color').click();
    await action('Teal').click();
    await page.evaluate(()=>view.refresh());
    assert.equal(await page.locator('.tng-colored').count(),1);
    assert.equal(await page.evaluate(()=>notes['Design.md'].taskGraphColor),'Teal');
    await card('Final design').click();
    await action('Card color').click();
    await action('Violet').click();
    await action('Card color').click();
    assert.equal(await action('Violet').getAttribute('aria-pressed'),'true');
    if (process.env.PREVIEW) await page.screenshot({path:process.env.PREVIEW});
    await action('Clear color').click();
    await page.evaluate(()=>view.refresh());
    assert.equal(await page.locator('.tng-colored').count(),1);
    assert.deepEqual(await page.evaluate(()=>notes['Final design.md']),{priority:'normal',other:42});
    await action('Card color').click();
    await action('Close palette').click();
    assert.equal(await page.locator('.tng-meta').count(),2);
    assert.equal(await card('Build site').locator('.tng-priority span:last-child').textContent(),'High');
    assert.match(await card('Build site').locator('time').textContent(),/^21 Jan/);
    assert.equal(await card('Build site').locator('small b').textContent(),'Final design');
    assert.equal(await card('Build site').locator('.tng-body').evaluate(e=>e.scrollHeight<=e.parentNode.clientHeight),true);
    await page.evaluate(()=>{tasks[2].blockedBy.push({uid:'Design'});view.app.metadataCache.getCache=()=>({frontmatter:{}});return view.refresh()});
    assert.equal(await page.locator('.tng-priority').count(),0);
    assert.match(await card('Build site').locator('small').textContent(),/\+1$/);
    assert.match(await card('Build site').locator('small').getAttribute('title'),/Final design, Design/);
    await page.evaluate(()=>{tasks[2].blockedBy.pop();view.app.metadataCache.getCache=p=>({frontmatter:notes[p]});return view.refresh()});
    await action('Edit').click();
    assert.equal(await page.evaluate(()=>window.edited),'Final design');
    await action('Subtask').click();
    assert.deepEqual(await page.evaluate(()=>created.projects),['[[Final design]]']);
    await card('Build site').click();
    await action('Link').click();
    await card('Final design').click();
    assert.match(await page.evaluate(()=>notices[0]),/cycle/);
    await action('More').click();
    await page.evaluate(()=>options['Remove prerequisite · Final design']());
    assert.equal(await page.locator('small').count(),0);
    await card('Final design').click();
    await action('Link').click();
    await card('Build site').click();
    assert.equal(await page.locator('small').count(),1);
    await card('Final design').click();
    await action('Card color').click();
    await action('Auto').click();
    const tint = ()=>card('Final design').evaluate(e=>e.style.getPropertyValue('--card-tint'));
    assert.equal(await tint(),'#539dfa');
    await card('Final design').locator('button.tng-status').click();
    assert.equal(await page.locator('small').count(),0);
    const circle = card('Final design').locator('button.tng-status');
    for (const [expected,blocked] of [['open',1],['in-progress',1],['done',0],['open',1],['in-progress',1],['done',0]]) {
      await circle.click();
      assert.equal(await page.evaluate(()=>tasks[4].status),expected);
      assert.equal(await tint(),{open:'#939ba8','in-progress':'#539dfa',done:'#49bf82'}[expected]);
      assert.equal(await page.evaluate(()=>notes['Final design.md'].taskGraphColor),'auto');
      assert.equal(await circle.evaluate(e=>e.classList.contains('in-progress')),expected==='in-progress');
      assert.equal(await circle.evaluate(e=>e.classList.contains('done')),expected==='done');
      assert.equal(await page.locator('small').count(),blocked);
    }
    const filter = page.locator('.tng-bar select');
    await filter.selectOption({label:'Ready to start'});
    assert.equal(await page.locator('.tng-card').count(),3);
    assert.equal(await card('Build site').count(),1);
    assert.equal(await card('Final design').count(),0);
    await page.evaluate(async()=>{
      tasks[2].blockedBy.push({uid:'Design'});
      tasks[1].status='in-progress';
      await view.refresh();
    });
    assert.equal(await card('Design').count(),1);
    assert.equal(await card('Build site').count(),0);
    await card('Design').locator('.tng-status').click();
    assert.equal(await card('Design').count(),0);
    assert.equal(await card('Build site').count(),1);
    await page.evaluate(async()=>{tasks[2].blockedBy.push({uid:'Missing'}); await view.refresh()});
    assert.equal(await card('Build site').count(),0);
    await page.evaluate(async()=>{tasks[2].blockedBy.splice(1);tasks[1].status='open';await view.refresh()});
    await page.locator('select').selectOption({label:'Completed'});
    assert.equal(await page.locator('.tng-card').count(),2);
    await page.locator('select').selectOption({label:'All tasks'});
    await page.locator('input').fill('Missing task');
    assert.equal(await page.locator('.tng-card').count(),0);
    await page.locator('input').fill('');
    await action('Zoom in').click();
    await action('Fit graph').click();
    const box = await card('Design').boundingBox();
    await page.mouse.move(box.x+80,box.y+30);
    await page.mouse.down();
    await page.mouse.move(box.x+100,box.y+50);
    await page.mouse.up();
    assert.equal(Math.round((await card('Design').boundingBox()).x-box.x),20);
    const move = async (x,y,dx,dy)=>{
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+dx,y+dy,{steps:5});
      await page.mouse.up();
    };
    const coords = ()=>page.locator('.tng-card').evaluateAll(cards=>cards.map(c=>{
      const r=c.getBoundingClientRect();return [r.x,r.y,c.dataset.path];
    }));
    const before = await coords();
    await action('Select').click();
    await move(28,110,1130,550);
    assert.equal(await page.locator('.tng-card.selected').count(),5);
    await move(before[1][0]+80,before[1][1]+34,20,-14);
    const after = await coords();
    after.forEach(([x,y],i)=>{
      assert.equal(Math.round(x-before[i][0]),20);
      assert.equal(Math.round(y-before[i][1]),-14);
    });
    await action('Select').click();
    await page.keyboard.press('Escape');
    await page.evaluate(async()=>{ tasks[4].blockedBy=[{uid:'Design'}]; await view.refresh(); });
    await card('Wireframes').click({modifiers:['Shift']});
    await card('Final design').click({modifiers:['Shift']});
    assert.equal(await page.locator('.tng-card.selected').count(),2);
    await page.getByPlaceholder('Group name').fill('Design sprint');
    await page.getByLabel('Group color',{exact:true}).fill('#e88c39');
    await action('Group').click();
    const label=page.locator('.tng-group-name');
    await label.waitFor();
    const frame = page.locator('.tng-frame');
    const frameColor = ()=>frame.evaluate(e=>e.style.getPropertyValue('--group-color'));
    assert.equal(await frameColor(),'#e88c39');
    await label.click();
    await page.getByLabel('Group color',{exact:true}).fill('#22bfa0');
    assert.equal(await frameColor(),'#22bfa0');
    const initial = await frame.boundingBox();
    const single = await card('Final design').boundingBox();
    const neighbor = await card('Wireframes').boundingBox();
    await move(single.x+65,single.y+22,-84,38);
    const expanded = await frame.boundingBox();
    assert.equal(Math.round(expanded.width-initial.width),84);
    assert.equal(Math.round(expanded.height-initial.height),38);
    assert.deepEqual(await card('Wireframes').boundingBox(),neighbor);
    await move(single.x+65-84,single.y+22+38,84,-38);
    assert.equal(Math.round((await frame.boundingBox()).width-initial.width),0);
    await page.keyboard.press('Escape');
    if (process.env.PREVIEW) await page.screenshot({path:process.env.PREVIEW+'.group.png'});
    const visual = await card('Final design').boundingBox();
    await page.keyboard.down('Alt');
    await page.mouse.move(visual.x+60,visual.y+25);
    await page.mouse.down();
    await page.mouse.move(visual.x-35,visual.y+125,{steps:5});
    assert.equal(await page.locator('.tng-detaching').count(),1);
    assert.equal(await label.textContent(),'Design sprint · 1');
    if (process.env.PREVIEW) await page.screenshot({path:process.env.PREVIEW+'.detach.png'});
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.keyboard.up('Alt');
    assert.equal(await page.locator('.tng-detaching').count(),0);
    assert.equal(await label.textContent(),'Design sprint · 2');
    assert.deepEqual(await card('Final design').boundingBox(),visual);
    const pos = await label.boundingBox();
    await move(pos.x+20,pos.y+6,-15,25);
    const shifted = await coords();
    shifted.forEach(([x,y,path],i)=>{
      const member = ['Final design.md','Wireframes.md'].includes(path);
      assert.equal(Math.round(x-after[i][0]),member?-15:0);
      assert.equal(Math.round(y-after[i][1]),member?25:0);
    });
    await page.evaluate(async()=>{
      await view.saving;
      await view.onClose();
      await view.onOpen();
    });
    assert.equal(await label.textContent(),'Design sprint · 2');
    assert.equal(await frameColor(),'#22bfa0');
    assert.equal(await page.evaluate(()=>view.manual.size),5);
    await label.click();
    await page.keyboard.press('Escape');
    await page.evaluate(async()=>{
      tasks[4].status='open';
      await view.refresh();
    });
    const originals = await coords();
    await action('Collapse Design sprint').click();
    const summary=page.locator('.tng-summary');
    assert.equal(await page.locator('.tng-card').count(),3);
    assert.equal(await page.locator('.tng-world>svg>path').count(),5);
    assert.equal(await summary.locator('.tng-counts span').allTextContents().then(x=>x.join(',')),'1 open,1 blocked,1 done');
    assert.equal(await summary.evaluate(e=>e.style.getPropertyValue('--group-color')),'#22bfa0');
    if (process.env.PREVIEW) await page.screenshot({path:process.env.PREVIEW+'.fold.png'});
    await page.evaluate(async()=>{await view.saving;await view.onClose();await view.onOpen()});
    assert.equal(await summary.count(),1);
    await filter.selectOption({label:'Ready to start'});
    assert.equal(await summary.count(),0);
    assert.equal(await card('Build site').count(),0);
    assert.equal(await card('Design').count(),1);
    await page.locator('select').selectOption({label:'Blocked'});
    assert.equal(await summary.locator('.tng-counts span').last().textContent(),'0 done');
    await page.locator('select').selectOption({label:'All tasks'});
    const originalCamera = await page.evaluate(()=>[view.zoom,view.offset]);
    await card('Design').click();
    await action('Focus dependencies').click();
    assert.equal(await summary.count(),0);
    assert.equal(await page.locator('.tng-card.tng-after').count(),2);
    assert.equal(await page.locator('.tng-card.tng-muted').count(),2);
    const depth = page.getByLabel('Dependency depth');
    await depth.selectOption('1');
    assert.equal(await page.locator('.tng-card.tng-after').count(),1);
    await card('Final design').click();
    await action('Focus dependencies').click();
    assert.equal(await page.locator('.tng-card.tng-before').count(),1);
    assert.equal(await page.locator('.tng-card.tng-after').count(),1);
    await depth.selectOption('Infinity');
    if (process.env.PREVIEW) await page.screenshot({path:process.env.PREVIEW+'.focus.png'});
    await page.keyboard.press('Escape');
    assert.equal(await summary.count(),1);
    assert.deepEqual(await page.evaluate(()=>[view.zoom,view.offset]),originalCamera);
    await card('Website launch').click();
    await action('Focus dependencies').click();
    assert.match(await page.locator('.tng-focus-bar').textContent(),/No dependency links/);
    await action('Exit focus').click();
    const foldedBox=await summary.boundingBox();
    await move(foldedBox.x+85,foldedBox.y+32,-26,20);
    await action('Expand Design sprint').click();
    const reopened=await coords();
    reopened.forEach(([x,y,path],i)=>{
      const member=['Final design.md','Wireframes.md'].includes(path);
      assert.equal(Math.round(x-originals[i][0]),member?-26:0);
      assert.equal(Math.round(y-originals[i][1]),member?20:0);
    });
    await page.evaluate(async()=>{tasks[4].blockedBy=[];await view.refresh()});
    await label.click();
    await page.getByPlaceholder('Group name').fill('New name');
    await action('Rename').click();
    assert.equal(await label.textContent(),'New name · 2');
    await label.click();
    await action('Reset group color').click();
    assert.equal(await frameColor(),'');
    await page.evaluate(async()=>{
      tasks.push({title:'Child',path:'Child.md',projects:['[[Final design]]'],status:'open'});
      tasks.push({title:'Prerequisite',path:'Prerequisite.md',status:'open'});
      tasks[3].blockedBy=[{uid:'Prerequisite'}];
      await view.refresh(true);
    });
    assert.equal(await label.textContent(),'New name · 4');
    assert.equal(await page.evaluate(()=>view.groups[0].paths.includes('Build site.md')),false);
    await card('Child').click();
    await action('More').click();
    await page.evaluate(()=>options['Detach from group']());
    assert.equal(await label.textContent(),'New name · 3');
    const prereq = await card('Prerequisite').boundingBox();
    await page.mouse.move(prereq.x+50,prereq.y+25);
    await page.mouse.down();
    await page.mouse.move(prereq.x+65,prereq.y+37);
    await page.keyboard.down('Alt');
    assert.match(await page.locator('.tng-hint').textContent(),/Release to detach/);
    await page.keyboard.up('Alt');
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>notices.at(-1)),'Detached from group');
    assert.equal(await label.textContent(),'New name · 2');
    await page.evaluate(async()=>{
      await view.saving;
      await view.onClose();
      tasks[5].blockedBy=[{uid:'Wireframes'}];
      tasks.push({title:'Follower',path:'Follower.md',status:'open',blockedBy:[{uid:'Final design'}]});
      await view.onOpen();
    });
    assert.equal(await label.textContent(),'New name · 3');
    assert.deepEqual(await page.evaluate(()=>view.groups[0].paths.slice().sort()),['Final design.md','Follower.md','Wireframes.md']);
    await label.click();
    await action('Ungroup').click();
    assert.equal(await label.count(),0);
    assert.equal(await page.locator('.tng-card').count(),8);
    await action('Fit graph').click();
    const dragCard = card('Design');
    const start = await dragCard.boundingBox();
    await page.evaluate(()=>{
      view.stage.addEventListener('pointerdown', e=>window.dragId=e.pointerId,{once:true});
    });
    await page.mouse.move(start.x+65,start.y+25);
    await page.mouse.down();
    await page.mouse.move(start.x+85,start.y+35);
    await page.evaluate(()=>view.stage.releasePointerCapture(window.dragId));
    await page.mouse.move(start.x+130,start.y+55);
    await page.mouse.up();
    const released = await dragCard.boundingBox();
    assert.equal(Math.round(released.x-start.x),65,'drop after capture loss');
    assert.equal(Math.round(released.y-start.y),30);
    await page.evaluate(async()=>{ await view.saving; await view.refresh(); });
    assert.deepEqual(await dragCard.boundingBox(),released);
    for (let i=0;i<10;i++) {
      const current = await dragCard.boundingBox();
      const dx = i%2 ? -27 : 27;
      await page.mouse.move(current.x+65,current.y+25);
      await page.mouse.down();
      await page.mouse.move(current.x+65+dx,current.y+25);
      if (i%2) await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
      else await page.evaluate(()=>view.refresh());
      await page.mouse.up();
      assert.equal(Math.round((await dragCard.boundingBox()).x-current.x),dx);
    }
    await page.evaluate(async()=>{await view.saving;await view.onClose();await view.onOpen()});
    assert.deepEqual(await page.evaluate(()=>view.manual.get('Design.md')),await page.evaluate(()=>new Map(saved.positions).get('Design.md')));
    assert.deepEqual(errors,[]);
    console.log('Graph interaction checks passed');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
