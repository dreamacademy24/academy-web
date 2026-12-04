(function(){
'use strict';
function install(){
if(typeof ptRenderProject!=='function')return;
var originalDetail=ptRenderDetail,originalTree=ptRenderTree;
var sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href='/staff-project-workspace.css?v=20261204-completed';document.head.appendChild(sheet);
function button(text,action,cls){var b=document.createElement('button');b.type='button';b.className=cls||'btn btn-secondary';b.textContent=text;b.onclick=action;return b;}
function plain(html){return new DOMParser().parseFromString(html||'','text/html').body.textContent||'';}
function openForm(project,parent,kind){
if(parent===project)parent=null;
var actor=CU,isProject=kind==='project',label=isProject?'프로젝트':kind==='task'?'할 일':'폴더',draftId=uid();
var dialog=document.createElement('dialog');dialog.className='pw-dialog';
dialog.innerHTML='<form><h2>새 '+label+' 만들기</h2><p class="pw-muted">'+(isProject?'큰 목표 하나를 프로젝트로 만들고, 분야별 폴더와 담당자별 할 일을 추가하세요.':esc((ptFindNode(parent)||ptFindNode(project)||{}).title||'')+' 안에 추가합니다.')+'</p><label>제목 <input name="title" required maxlength="180" placeholder="'+(isProject?'예: 2026 할로윈 파티':kind==='folder'?'예: 공간 연출 및 데코레이션':'예: 포토존 소품 구매')+'"></label><label>설명 <textarea name="body" rows="4" placeholder="목표, 준비 내용, 확인할 사항을 적어주세요."></textarea></label><label>마감일 <input name="due" type="date"></label><fieldset><legend>담당자 · 여러 명 선택 가능</legend><div class="pw-people"></div></fieldset><p class="pw-muted">담당자와 날짜는 나중에도 수정할 수 있습니다.</p><p class="pw-error" role="alert"></p><footer></footer></form>';
var form=dialog.querySelector('form'),people=dialog.querySelector('.pw-people'),busy=false;
var categoryRows=[];
if(isProject){var shareLabel=document.createElement('label');shareLabel.innerHTML='<input type="checkbox" name="projectShare"> 현지직원 공유 <small>선택하면 이 프로젝트의 하위 분류·글·댓글 전체를 현지직원이 볼 수 있습니다.</small>';form.querySelector('fieldset').before(shareLabel);}
if(isProject){var section=document.createElement('section');section.className='pw-category-fields';section.innerHTML='<h3>하위 분류 미리 만들기 <small>(선택)</small></h3><p class="pw-muted">부서·장소·업무 분야별로 나누세요. 만든 뒤에도 추가할 수 있습니다.</p><div class="pw-category-rows"></div>';var add=button('+ 분류 추가',function(){var wrap=document.createElement('div'),input=document.createElement('input'),item={id:uid(),input:input};input.placeholder='예: 드림 아카데미';input.setAttribute('aria-label','하위 분류 이름');input.maxLength=180;wrap.className='pw-category-row';wrap.append(input,button('×',function(){categoryRows=categoryRows.filter(function(x){return x!==item;});wrap.remove();}));categoryRows.push(item);section.querySelector('.pw-category-rows').append(wrap);input.focus();});section.append(add);form.querySelector('footer').before(section);}
(typeof ALL!=='undefined'?ALL:[]).forEach(function(p){var l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.name='assignee';c.value=p.id;l.append(c,document.createTextNode(p.name));people.append(l);});
var cancel=button('취소',function(){if(!busy)dialog.close();}),save=button(label+' 만들기',null,'btn btn-primary');save.type='submit';form.querySelector('footer').append(cancel,save);
dialog.addEventListener('cancel',function(e){if(busy)e.preventDefault();});dialog.addEventListener('close',function(){dialog.remove();});
form.onsubmit=async function(e){e.preventDefault();if(busy)return;var title=form.elements.title.value.trim();if(!title){form.elements.title.focus();return;}var id=draftId,row={id:id,project_id:isProject?id:project,parent_id:isProject?null:(parent||null),kind:kind,title:title,body:esc(form.elements.body.value).replace(/\n/g,'<br>'),due:form.elements.due.value||null,assignees:Array.from(form.querySelectorAll('[name=assignee]:checked')).map(function(c){return c.value;}),status:'todo',done:false,sort_idx:isProject?0:ptChildren(parent,project).length,created_by:actor.id,created_at:ptNow(),updated_at:ptNow()};
if(isProject){row.project_teacher_shared=!!form.elements.projectShare.checked;row.teacher_shared=row.project_teacher_shared;}else{var pr=ptFindNode(project);row.teacher_shared=!!(pr&&pr.project_teacher_shared);}
busy=true;save.disabled=true;cancel.disabled=true;save.textContent='저장 중…';form.querySelector('.pw-error').textContent='';
try{var payload=[row];if(isProject)categoryRows.filter(function(x){return x.input.value.trim();}).forEach(function(x,i){payload.push(Object.assign({},row,{id:x.id,project_id:id,parent_id:null,kind:'folder',title:x.input.value.trim(),body:'',due:null,assignees:[],sort_idx:i}));});var rows=await sbUpsert('project_nodes',payload.length===1?row:payload);if(!Array.isArray(rows)||!payload.every(function(p){return rows.some(function(n){return n.id===p.id;});}))throw Error('저장 결과를 확인하지 못했습니다.');if(CU!==actor){dialog.close();return;}rows.forEach(function(n){var index=PT.nodes.findIndex(function(x){return x.id===n.id;});if(index<0)PT.nodes.push(n);else PT.nodes[index]=n;});rows.forEach(function(n){if(n.teacher_shared)ptAutoTranslate(n);});if(parent)PT.openMap[parent]=true;dialog.close();if(isProject){PT.sel=null;ptRenderProject(id);}else{PT.sel=id;ptRenderProject(project);_ptNotify(id,'새 '+label+' 추가');}}
catch(error){form.querySelector('.pw-error').textContent='저장하지 못했습니다. 입력한 내용은 유지됩니다. '+error.message;}
finally{busy=false;save.disabled=false;cancel.disabled=false;save.textContent=label+' 만들기';}};
document.body.append(dialog);dialog.showModal();form.elements.title.focus();
}
var originalComments=ptRenderComments;ptRenderComments=function(id){if(PT.sel===id)originalComments(id);};
var nav={project:null,top:null,scope:null,query:'',person:'',sort:'order',direction:1},listSelected=null;
function root(){return document.getElementById('ptRoot');}
function installResize(){
var grid=root().querySelector('.pw-split-grid');if(!grid)return;
var key='staff-project-split-width:'+(CU&&CU.id||'staff'),ratio=55,drag=null;
try{var saved=localStorage.getItem(key);if(saved!==null&&Number.isFinite(Number(saved)))ratio=Number(saved);}catch(e){}
var handle=document.createElement('div');handle.className='pw-resizer';handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');handle.setAttribute('aria-label','왼쪽 업무 목록 너비 조절');handle.setAttribute('aria-controls','pwRows');handle.setAttribute('aria-valuemin','25');handle.setAttribute('aria-valuemax','70');handle.title='좌우로 드래그 · 방향키로 조절 · 두 번 클릭하면 기본 너비';handle.innerHTML='<span aria-hidden="true">↔</span>';grid.insertBefore(handle,grid.lastElementChild);
function apply(value,save){ratio=Math.max(25,Math.min(70,value));grid.style.setProperty('--pw-left',ratio+'fr');grid.style.setProperty('--pw-right',(100-ratio)+'fr');handle.setAttribute('aria-valuenow',String(Math.round(ratio)));handle.setAttribute('aria-valuetext','왼쪽 '+Math.round(ratio)+'%, 오른쪽 '+Math.round(100-ratio)+'%');if(save)try{localStorage.setItem(key,String(ratio));}catch(e){}}
handle.onpointerdown=function(e){if(e.button!==0||matchMedia('(max-width:780px)').matches)return;e.preventDefault();drag={id:e.pointerId,start:ratio,x:e.clientX,width:grid.getBoundingClientRect().width-20};handle.setPointerCapture(e.pointerId);grid.classList.add('pw-resizing');handle.focus();};
handle.onpointermove=function(e){if(drag&&drag.id===e.pointerId)apply(drag.start+(e.clientX-drag.x)/Math.max(1,drag.width)*100,false);};
function end(e){if(!drag||drag.id!==e.pointerId)return;drag=null;grid.classList.remove('pw-resizing');apply(ratio,true);if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);}
handle.onpointerup=end;handle.onpointercancel=end;handle.onlostpointercapture=end;
handle.onkeydown=function(e){var value=ratio;if(e.key==='ArrowLeft')value-=2;else if(e.key==='ArrowRight')value+=2;else if(e.key==='Home')value=25;else if(e.key==='End')value=70;else if(e.key==='Enter')value=55;else return;e.preventDefault();apply(value,true);};handle.ondblclick=function(){apply(55,true);};apply(ratio,false);
var hint=document.createElement('p');hint.className='pw-resize-hint';hint.textContent='↔ 가운데 경계선을 드래그하면 좌우 너비를 조절할 수 있습니다. 두 번 클릭하면 기본 너비로 돌아갑니다.';grid.before(hint);
}
function people(ids){return '<span class="pw-avatars">'+(ids||[]).map(function(id){var p=getP(id);if(!p)return '';return '<span class="pt-av" title="'+esc(p.name)+'" style="background:'+(/^#[0-9a-f]{3,8}$/i.test(p.color||'')?p.color:'#7763c6')+'">'+esc(p.initial||p.name.slice(0,1))+'</span>';}).join('')+'</span>';}
function members(pr){return Array.from(new Set([].concat(pr.assignees||[],...PT.nodes.filter(function(n){return n.project_id===pr.id;}).map(function(n){return n.assignees||[];}))));}
function badge(status){return '<span class="pw-status '+status+'">'+({todo:'대기',doing:'진행 중',done:'완료'}[status]||'대기')+'</span>';}
function cleanTitle(t){return String(t||'').replace(/^\d+\.\s*/,'');}
function children(id){return ptChildren(id,PT.cur);}
function within(id,parent){return id===parent||ptDescendants(parent,PT.cur).some(function(n){return n.id===id;});}
function setScope(id){nav.scope=id;nav.query='';PT.sel=null;renderTabs();renderRows();showScope();}
function showScope(){var scope=ptFindNode(nav.scope||nav.top||PT.cur);if(scope){PT.sel=scope.id;ptRenderDetail(scope.id);renderRows();}}
function renderTabs(){var r=root(),major=r.querySelector('.pw-major'),minor=r.querySelector('.pw-minor');if(!major)return;major.replaceChildren();minor.replaceChildren();var tops=children(null).filter(function(n){return n.kind==='folder';});major.append(button('전체',function(){nav.top=null;setScope(null);},!nav.top?'selected':''));tops.forEach(function(n){major.append(button(cleanTitle(n.title),function(){nav.top=n.id;setScope(n.id);},nav.top===n.id?'selected':''));});major.append(button('+ 대분류',function(){ptAddNode(PT.cur,null,'folder');},'pw-add-tab'));
if(nav.top){var branch=ptFindNode(nav.scope),chain=[];while(branch&&branch.id!==nav.top){chain.unshift(branch);branch=ptFindNode(branch.parent_id);}if(chain.length)minor.append(button('전체',function(){setScope(nav.top);},nav.scope===nav.top?'selected':''));else minor.append(button('전체',function(){setScope(nav.top);},'selected'));
var parent=chain.length?chain[chain.length-1].parent_id:nav.top;
if(parent!==nav.top)minor.append(button('↖ 상위 분류',function(){setScope(parent);},''));
children(parent).filter(function(n){return n.kind==='folder';}).forEach(function(n){minor.append(button(cleanTitle(n.title),function(){setScope(n.id);},nav.scope===n.id?'selected':''));});minor.append(button('+ 하위 분류',function(){ptAddNode(PT.cur,nav.scope||nav.top,'folder');},'pw-add-tab'));}
minor.hidden=!nav.top;}
function pool(){var scope=nav.scope||nav.top;var nodes=scope?ptDescendants(scope,PT.cur):PT.nodes.filter(function(n){return n.project_id===PT.cur&&n.kind!=='project';});if(scope&&!nodes.length&&ptFindNode(scope))nodes=[ptFindNode(scope)];return nodes.filter(function(n){return n.kind==='task'||(n.kind==='folder'&&!children(n.id).length);});}
var orderingProject=null, orderBusy=false;
function orderedRows(rows, project){
  var ranks=new Map((project.work_order||[]).map(function(id,index){return [id,index];}));
  return rows.slice().sort(function(a,b){return (ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity);});
}
async function moveWork(id,neighbor,edge){
  if(orderBusy||!neighbor)return;
  var project=ptFindNode(PT.cur), revision=project.work_order_revision||0;
  var all=orderedRows(PT.nodes.filter(function(n){return n.project_id===project.id&&n.kind!=='project';}),project).map(function(n){return n.id;});
  var a=all.indexOf(id),b=all.indexOf(neighbor);if(a<0||b<0)return;
    if(edge){
    all.splice(a,1);
    all.splice(all.indexOf(neighbor)+(edge==='after'?1:0),0,id);
  }else{all[a]=neighbor;all[b]=id;}
  orderBusy=true;
  try{
    var saved=await sbPatch('project_nodes','id=eq.'+encodeURIComponent(project.id)+'&work_order_revision=eq.'+revision,{work_order:all,work_order_revision:revision+1});
    if(!saved.length){
      var fresh=await sbGet('project_nodes','select=work_order,work_order_revision&id=eq.'+encodeURIComponent(project.id));
      if(fresh.length)Object.assign(project,fresh[0]);
      throw Error('다른 직원이 순서를 변경했어요. 최신 목록에서 다시 선택해 주세요.');
    }
    project.work_order=all;project.work_order_revision=revision+1;
  }catch(e){alert('순서를 저장하지 못했어요. '+e.message);}
  finally{orderBusy=false;if(PT.cur===project.id){renderRows();var row=Array.from(root().querySelectorAll('#pwRows tr')).find(function(tr){return tr.dataset.nodeId===id;});if(row)row.scrollIntoView({block:'nearest'});}}
}
function dragHandle(row){
  var grip=button('⠿ 이동',function(e){e.stopPropagation();});
  grip.title='끌어서 순서 변경';grip.setAttribute('aria-label','끌어서 순서 변경');
  grip.style.cssText='touch-action:none;cursor:grab;min-height:36px;user-select:none';
  grip.onpointerdown=function(e){
    if(orderBusy||!e.isPrimary||e.button!==0)return;
    var pointer=e.pointerId, list=row.closest('.pw-table-scroll'), target=null,edge='',frame=0,x=e.clientX,y=e.clientY;
    var originY=y,active=false;
    grip.setPointerCapture(pointer);
    function clear(){if(target)target.style.boxShadow='';target=null;}
    function locate(){
      clear();var hit=document.elementFromPoint(x,y),r=hit&&hit.closest('#pwRows tr[data-node-id]');
      if(!r||r===row||r.parentNode!==row.parentNode||r.classList.contains('completed')!==row.classList.contains('completed'))return;
      target=r;var box=r.getBoundingClientRect();edge=y<box.top+box.height/2?'before':'after';
      r.style.boxShadow=edge==='before'?'inset 0 3px #7150dc':'inset 0 -3px #7150dc';
    }
    function scroll(){
      if(!grip.isConnected){finish(false);return;}
      var box=list.getBoundingClientRect();
      if(x>=box.left&&x<=box.right&&y>=box.top-12&&y<=box.bottom+12){
        if(y<box.top+35)list.scrollTop-=9;else if(y>box.bottom-35)list.scrollTop+=9;
      }
      locate();frame=requestAnimationFrame(scroll);
    }
    function finish(save){
      cancelAnimationFrame(frame);if(save&&active)locate();
      var dest=target&&target.dataset.nodeId;clear();row.style.opacity='';grip.style.cursor='grab';
      grip.onpointermove=grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=null;
      if(grip.hasPointerCapture(pointer))grip.releasePointerCapture(pointer);
      if(save&&active&&dest)void moveWork(row.dataset.nodeId,dest,edge);
    }
    grip.onpointermove=function(ev){if(ev.pointerId!==pointer)return;x=ev.clientX;y=ev.clientY;
      if(!active&&Math.abs(y-originY)>=4){active=true;row.style.opacity='.55';grip.style.cursor='grabbing';scroll();}
      if(active)locate();
    };
    grip.onpointerup=function(ev){if(ev.pointerId===pointer){x=ev.clientX;y=ev.clientY;finish(true);}};
    grip.onpointercancel=grip.onlostpointercapture=function(){finish(false);};
  };
  return grip;
}
function renderRows(){
var host=document.getElementById('pwRows');if(!host)return;
var u=typeof _ptUnreadSet==='function'?_ptUnreadSet():{};
var rows=pool().filter(function(n){return (!nav.query||(n.title+' '+plain(n.body)).toLowerCase().includes(nav.query.toLowerCase()))&&(!nav.person||(n.assignees||[]).includes(nav.person));});
var checklistById=new Map(),statusById=new Map();
rows.forEach(function(n){
  var checklist=_staffProjectChecklist(n.body);
  checklistById.set(n.id,checklist);
  statusById.set(n.id,_staffProjectStatus(n,checklist));
});
function isComplete(n){return statusById.get(n.id)==='done';}
function sortValue(n){return nav.sort==='status'?statusById.get(n.id):n.due||'9999';}
if(nav.sort==='order')rows=orderedRows(rows,ptFindNode(PT.cur));
else rows.sort(function(a,b){return sortValue(a).localeCompare(sortValue(b))*nav.direction;});
var open=rows.filter(function(n){return !isComplete(n);});
var done=rows.filter(isComplete);
var view=nav.view||'all';
var tabs=root().querySelector('.pw-status-views');
if(!tabs){
  tabs=document.createElement('div');tabs.className='pw-status-views pw-minor';
  tabs.setAttribute('role','group');tabs.setAttribute('aria-label','업무 상태별 보기');
  root().querySelector('.pw-filters').before(tabs);
}
tabs.replaceChildren();
[['all','전체',rows.length],['open','할 일',open.length],['done','완료 항목',done.length]].forEach(function(tabInfo){
  var key=tabInfo[0],selected=key===view;
  var tab=button(tabInfo[1]+' ('+tabInfo[2]+')',function(){
    nav.view=key;PT.sel=null;renderRows();showScope();
  },selected?'selected':'');
  tab.setAttribute('aria-pressed',String(selected));tabs.append(tab);
});
rows=view==='done'?done:view==='open'?open:open.concat(done);
root().querySelector('.pw-table-title').textContent=cleanTitle((ptFindNode(nav.scope||nav.top)||{}).title)||'전체 업무';root().querySelector('.pw-count').textContent=rows.length+'개 항목';
host.replaceChildren();
rows.forEach(function(n,index){
  var tr=document.createElement('tr'),checklist=checklistById.get(n.id),complete=isComplete(n);
  tr.dataset.nodeId=n.id;
  tr.classList.toggle('selected',n.id===PT.sel);
  tr.classList.toggle('completed',complete);
  tr.innerHTML='<td><button class="pw-row-title">'+(n.kind==='folder'?'📁 ':'')+esc(cleanTitle(n.title))+'</button><small>'+(n.kind==='folder'?'분류 내용':'할 일')+(checklist.total?' · ☑ '+checklist.checked+'/'+checklist.total:'')+(u[n.id]?' · <b class="pw-new">새 소식</b>':'')+'</small></td><td>'+people(n.assignees)+'</td><td>'+esc(n.due||'미정')+'</td><td>'+badge(statusById.get(n.id))+'</td>';
  tr.querySelector('button').onclick=function(){ptSelect(n.id);};
  tr.onclick=function(e){if(!e.target.closest('button'))ptSelect(n.id);};
  if(orderingProject===PT.cur&&nav.sort==='order'){
    var controls=document.createElement('div');controls.append(dragHandle(tr));
    [['↑','위로',-1],['↓','아래로',1]].forEach(function(item){
      var target=rows[index+item[2]],btn=button(item[0],function(){moveWork(n.id,target&&target.id);});
      btn.disabled=!target||isComplete(target)!==complete;
      btn.setAttribute('aria-label',cleanTitle(n.title)+' '+item[1]);btn.title=item[1];btn.style.minHeight='32px';controls.append(btn);
    });
    tr.cells[0].append(controls);
  }
  host.append(tr);
});
if(!rows.length)host.innerHTML='<tr><td colspan="4" class="pw-empty">'+(nav.query||nav.person?'검색 조건에 맞는 항목이 없습니다.':view==='done'?'완료된 항목이 없습니다.':view==='open'?'현재 남은 할 일이 없습니다.':'등록된 업무가 없습니다.')+'</td></tr>';
}
ptRenderTree=function(id){if(root()&&root().classList.contains('pw-split')){renderTabs();renderRows();}else originalTree(id);};
ptSelect=function(id){var n=ptFindNode(id);if(!n)return;PT.sel=id;ptMarkNodeRead(id);renderRows();ptRenderDetail(id);var detail=document.getElementById("ptDetail");if(detail){detail.scrollTop=0;if(window.matchMedia("(max-width:780px)").matches)detail.scrollIntoView({block:"start"});}};
ptRenderDetail=function(id){originalDetail(id);var el=document.getElementById('ptDetail'),n=ptFindNode(id);if(!el||!n)return;el.classList.add('pw-detail');var actions=el.firstElementChild;actions.classList.add('pw-detail-actions');actions.hidden=true;var title=el.querySelector('#ptTitle');if(title){title.setAttribute('aria-label','항목 제목');title.readOnly=true;}var body=el.querySelector('#ptBody'),toolbar=el.querySelector('.pt-toolbar');if(body){body.contentEditable='false';body.classList.add('pw-reading');}if(toolbar)toolbar.hidden=true;
var edit=button('✎ 편집',function(){var editing=body&&body.contentEditable==='true';actions.hidden=editing;if(title)title.readOnly=editing;if(body){if(editing)ptSaveField(id,'body',ptSyncBody(body));body.contentEditable=editing?'false':'true';body.classList.toggle('pw-reading',editing);}if(toolbar)toolbar.hidden=editing;edit.textContent=editing?'✎ 편집':'편집 마치기';if(!editing&&body)body.focus();},'pw-edit');el.prepend(edit);
if(n.kind==='task'){
  var complete=button('업무 완료',async function(){complete.disabled=true;try{await ptToggleDone(id);}finally{complete.disabled=false;renderRows();}},'btn btn-primary pw-complete');
  el.append(complete);_staffProjectSyncCompletionControls(n);
}
};
ptRenderProject=function(id){var pr=ptFindNode(id),r=root();if(!r||!pr)return;if(nav.project!==id){nav={project:id,top:null,scope:null,query:'',person:'',sort:'order',direction:1};}PT.cur=id;var selected=ptFindNode(PT.sel);if(selected&&selected.project_id===id&&selected.kind!=='project'){var chain=ptPath(selected.id).filter(function(n){return n.kind==='folder';});if(chain.length){nav.top=chain[0].id;nav.scope=selected.kind==='folder'?selected.id:selected.parent_id;}}else PT.sel=null;
r.className='pw-workspace pw-split';r.innerHTML='<header class="pw-hero"><div><button class="pw-back">← 전체 프로젝트</button><h1>'+esc(pr.title)+'</h1><p>분야별로 업무를 확인하고, 오른쪽에서 내용을 이어서 작성하세요.</p></div><div class="pw-project-meta"><small>프로젝트 마감일</small><strong>'+esc(pr.due||'미정')+'</strong><button class="pw-settings">프로젝트 정보 편집</button></div></header><nav class="pw-major" aria-label="대분류"></nav><nav class="pw-minor" aria-label="세부 분류"></nav><div class="pw-split-grid"><section class="pw-table-panel"><header class="pw-list-tools"><h2 class="pw-table-title"></h2><span class="pw-count"></span><button class="pw-new-task btn btn-primary">+ 할 일</button></header><div class="pw-filters"><input type="search" placeholder="업무 검색" aria-label="업무 검색"><select aria-label="담당자 필터"><option value="">담당자 전체</option></select></div><div class="pw-table-scroll"><table><thead><tr><th>업무명</th><th>담당</th><th><button data-sort="due">마감 ↕</button></th><th><button data-sort="status">상태 ↕</button></th></tr></thead><tbody id="pwRows"></tbody></table></div><p class="pw-tip">업무명을 누르면 오른쪽에서 확인합니다. 📁 항목은 기존 분류에 작성한 내용입니다.</p></section><section id="ptDetail" class="pt-detail" aria-label="선택한 업무 상세"></section></div>';
var orderButton=button(orderingProject===id?'순서 편집 마치기':'순서 변경',function(){orderingProject=orderingProject===id?null:id;nav.sort='order';orderButton.textContent=orderingProject?'순서 편집 마치기':'순서 변경';renderRows();});r.querySelector('.pw-list-tools').append(orderButton);r.querySelector('.pw-back').onclick=function(){ptRenderList();};r.querySelector('.pw-settings').onclick=function(){ptSelect(id);};r.querySelector('.pw-new-task').onclick=function(){ptAddNode(id,nav.scope||nav.top,'task');};var search=r.querySelector('input[type=search]');search.value=nav.query;search.oninput=function(){nav.query=search.value;renderRows();};var sel=r.querySelector('.pw-filters select');(typeof ALL!=='undefined'?ALL:[]).forEach(function(p){var o=document.createElement('option');o.value=p.id;o.textContent=p.name;sel.append(o);});sel.value=nav.person;sel.onchange=function(){nav.person=sel.value;renderRows();};r.querySelectorAll('[data-sort]').forEach(function(b){b.onclick=function(){nav.direction=nav.sort===b.dataset.sort?-nav.direction:1;nav.sort=b.dataset.sort;renderRows();};});renderTabs();renderRows();if(PT.sel)ptRenderDetail(PT.sel);else showScope();};
ptRenderList=function(mode){if(mode==='active'||mode==='past')PT.listMode=mode;PT.cur=null;PT.sel=null;var r=root();if(!r)return;var projects=PT.nodes.filter(function(n){return n.kind==='project';}).sort(function(a,b){return String(b.created_at||'').localeCompare(String(a.created_at||''));}),past=projects.filter(function(n){return ptIsPast(n.id);}).length,isPast=PT.listMode==='past';r.className='pw-workspace pw-list';r.innerHTML='<header class="pw-hero"><div><h1>프로젝트</h1><p>함께 진행하는 일을 프로젝트별로 모아봅니다.</p></div><button class="pw-create btn btn-primary">+ 프로젝트 만들기</button></header><div class="pw-project-list-grid"><section class="pw-table-panel"><div class="pw-list-tools"><div class="pw-list-tabs"></div><input type="search" placeholder="프로젝트 이름 검색" aria-label="프로젝트 이름 검색"></div><div class="pw-table-scroll"><table><thead><tr><th>프로젝트</th><th>담당자</th><th>진행 상황</th><th>마감일</th><th>새 소식</th></tr></thead><tbody></tbody></table></div></section><aside class="pw-project-preview" aria-label="프로젝트 미리보기"></aside></div>';
r.querySelector('.pw-create').onclick=ptNewProject;var tabs=r.querySelector('.pw-list-tabs');tabs.append(button('진행 중 '+(projects.length-past),function(){ptRenderList('active');},!isPast?'selected':''),button('완료 '+past,function(){ptRenderList('past');},isPast?'selected':''));
function preview(pr){listSelected=pr.id;r.querySelectorAll('tbody tr').forEach(function(tr){tr.classList.toggle('selected',tr.dataset.id===pr.id);});var panel=r.querySelector('.pw-project-preview');var folders=ptChildren(null,pr.id).filter(function(n){return n.kind==='folder';});panel.innerHTML='<span class="pw-project-art">'+(/할로윈/.test(pr.title)?'🎃':/인스타/.test(pr.title)?'📸':'📂')+'</span><h2>'+esc(pr.title)+'</h2><p>'+esc(plain(pr.body)||'분야별 업무와 진행 상황을 함께 확인하세요.')+'</p><h3>프로젝트 구성</h3><div class="pw-preview-folders">'+folders.map(function(n){return '<div>📁 '+esc(cleanTitle(n.title))+'</div>';}).join('')+'</div>';panel.append(button('프로젝트 열기 →',function(){PT.sel=null;ptRenderProject(pr.id);},'btn btn-primary'));}
function rows(){var query=r.querySelector('input[type=search]').value.toLowerCase(),shown=projects.filter(function(n){return ptIsPast(n.id)===isPast&&n.title.toLowerCase().includes(query);}),host=r.querySelector('tbody'),u=typeof _ptUnreadSet==='function'?_ptUnreadSet():{};host.replaceChildren();shown.forEach(function(pr){var tr=document.createElement('tr'),progress=ptProgress(pr.id),count=PT.nodes.filter(function(n){return n.project_id===pr.id&&u[n.id];}).length;tr.dataset.id=pr.id;tr.innerHTML='<td><button class="pw-row-title">'+esc(pr.title)+'</button><small>'+ptChildren(null,pr.id).map(function(n){return esc(cleanTitle(n.title));}).slice(0,3).join(' · ')+'</small></td><td>'+people(members(pr))+'</td><td><b>'+progress+'%</b><div class="pw-progress"><i style="width:'+progress+'%"></i></div></td><td>'+esc(pr.due||'미정')+'</td><td>'+(count?'<span class="pw-new">● '+count+'</span>':'—')+'</td>';tr.onclick=function(){preview(pr);};tr.querySelector('button').onclick=function(e){e.stopPropagation();PT.sel=null;ptRenderProject(pr.id);};host.append(tr);});if(shown.length)preview(shown.find(function(p){return p.id===listSelected;})||shown[0]);else{host.innerHTML='<tr><td colspan="5" class="pw-empty">프로젝트가 없습니다.</td></tr>';r.querySelector('.pw-project-preview').innerHTML='<p>새 프로젝트를 만들어 시작하세요.</p>';}}
r.querySelector('input[type=search]').oninput=rows;rows();};

var sharingDetail=ptRenderDetail;
ptRenderDetail=function(id){
 sharingDetail(id);
 var el=document.getElementById('ptDetail'),n=ptFindNode(id);if(!el||!n)return;
 el.querySelectorAll('input[onchange*="ptToggleShare"]').forEach(function(input){var box=input.parentElement&&input.parentElement.parentElement;if(box)box.remove();});
 var pr=ptFindNode(n.project_id),box=document.createElement('div');box.className='pw-project-sharing';box.style.cssText='margin:12px 0;padding:14px;border:1px solid #dedbea;border-radius:10px;background:#f8f7fc';
 if(n.kind==='project'&&n.origin!=='teacher'){
  var label=document.createElement('label');label.textContent='현지직원 공유 · 프로젝트 전체 ';var select=document.createElement('select');select.setAttribute('aria-label','프로젝트 현지직원 공유');
  if(n.project_teacher_shared==null){var legacy=document.createElement('option');legacy.value='';legacy.textContent='기존 공개 범위 유지 · 설정을 선택하세요';select.append(legacy);}
  [['false','비공유'],['true','공유']].forEach(function(v){var op=document.createElement('option');op.value=v[0];op.textContent=v[1];select.append(op);});
  select.value=n.project_teacher_shared==null?'':String(n.project_teacher_shared);
  select.onchange=async function(){if(select.value==='')return;select.disabled=true;try{await ptToggleShare(n.id,select.value==='true');}catch(e){select.disabled=false;select.value=n.project_teacher_shared==null?'':String(n.project_teacher_shared);alert('공유 설정을 저장하지 못했습니다. '+e.message);}};
  label.append(select);box.append(label);
  var hint=document.createElement('p');hint.textContent='이 설정은 모든 하위 분류·글·댓글에 적용됩니다. 담당자 배정으로 공개 범위가 바뀌지 않습니다.';box.append(hint);
 }else{
  box.textContent='현지직원 공유: 프로젝트 설정을 따릅니다. ';
  if(pr&&pr.origin!=='teacher')box.append(button('프로젝트 공유 설정',function(){ptSelect(pr.id);}));
 }
 var title=el.querySelector('#ptTitle');if(title)title.after(box);else el.prepend(box);
};
ptToggleShare=async function(id,on){
 var pr=ptFindNode(id);if(!pr||pr.kind!=='project'||pr.origin==='teacher')return;
 var rows=await sbPatch('project_nodes','id=eq.'+encodeURIComponent(id),{project_teacher_shared:!!on,updated_at:ptNow()});
 if(!Array.isArray(rows)||!rows.some(function(n){return n.id===id&&n.project_teacher_shared===!!on;}))throw Error('저장 결과를 확인하지 못했습니다.');
 await ptLoadAll();ptRenderDetail(id);ptRenderTree(id);
 if(on){var queue=PT.nodes.filter(function(n){return n.project_id===id&&n.teacher_shared;});var workers=Array.from({length:Math.min(3,queue.length)},async function(){while(queue.length){var n=queue.shift();await new Promise(function(resolve){ptAutoTranslate(n,resolve);});}});Promise.all(workers).then(function(){if(PT.sel===id)ptRenderDetail(id);});}
};
ptPickAssignees=function(id){
 var n=ptFindNode(id);if(!n)return;
 var ov=document.createElement('div');ov.className='pt-ovl';
 var card=document.createElement('div');card.className='pt-ovl-card';card.innerHTML='<h3>담당자 선택</h3><p>공유 여부는 프로젝트 설정에서만 변경합니다.</p>';
 var choices=[].concat(ALL||[],typeof TEACHERS!=='undefined'?TEACHERS:[]);
 choices.forEach(function(p){var label=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.value=p.id;c.checked=(n.assignees||[]).indexOf(p.id)>=0;label.style.cssText='display:inline-flex;gap:6px;margin:8px';label.append(c,document.createTextNode(p.name));card.append(label);});
 card.append(button('취소',function(){ov.remove();}),button('저장',async function(){var ids=Array.from(card.querySelectorAll('input:checked')).map(function(c){return c.value;});try{await sbPatch('project_nodes','id=eq.'+encodeURIComponent(id),{assignees:ids,updated_at:ptNow()});n.assignees=ids;_ptNotify(id,'담당자 변경');ids.forEach(function(x){if(x!==(CU&&CU.id)&&String(x).indexOf('admin-')!==0)createNotif(x,'project',id,'프로젝트 항목 담당 배정: '+String(n.title||'').slice(0,24)+' ('+((CU&&CU.name)||'')+')');});ov.remove();ptRenderTree(PT.cur);ptRenderDetail(id);}catch(e){alert('저장하지 못했습니다. '+e.message);}},'btn btn-primary'));
 ov.append(card);document.body.append(ov);
};
var renderResizableProject=ptRenderProject;ptRenderProject=function(id){renderResizableProject(id);installResize();};
ptNewProject=function(){openForm(null,null,'project');};ptAddNode=function(project,parent,kind){openForm(project,parent,kind||'folder');};
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install);else install();
})();


(function(){var s=document.createElement('script');s.src='/staff-project-comment-alerts.js?v=20261002-classes';document.head.appendChild(s);})();

