(() => {
  const byId=id=>document.getElementById(id);
  const login=byId('admin-login');
  const content=byId('admin-content');
  const status=byId('admin-status');
  const labels={pendiente:'Pendiente',en_revision:'En revisión',cerrado:'Cerrado',sin_senales:'Sin señales detectadas',medio:'Señales moderadas',alto:'Señales altas',mensaje:'Mensaje',enlace:'Enlace',otro:'Otro',correo:'Correo',sms:'SMS',mensajeria:'Mensajería',redes:'Redes sociales'};
  const pages={reports:0,analyses:0,knowledge:0};
  let version=0;
  const date=value=>new Date(value).toLocaleString('es-CR');
  function clearPrivate(){content.hidden=true;login.hidden=false;['admin-reports','admin-analyses','admin-knowledge','admin-stats'].forEach(id=>byId(id).replaceChildren());}
  async function request(path,body){
    const response=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(10000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    const data=await response.json();
    if(response.status===401){version++;clearPrivate();}
    if(!response.ok)throw new Error(data.error?.message||'No se pudo cargar el panel.');
    return data;
  }
  function element(tag,text,className){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;}
  function renderRecords(kind,data){
    const list=byId('admin-'+kind);list.replaceChildren();
    if(!data.items.length)list.append(element('p','No hay registros para mostrar.','admin-empty'));
    for(const row of data.items){
      const article=element('article',undefined,'admin-record');
      article.append(element('strong',kind==='reports'?`${labels[row.type]} · ${labels[row.medium]}`:kind==='knowledge'?row.label:labels[row.risk]),element('small',date(row.createdAt)+' · '+row.id));
      if(kind==='reports'){
        article.append(element('p',row.description));
        if(row.content){const evidence=element('details',undefined,'knowledge-evidence');evidence.append(element('summary','Ver contenido reportado'),element('pre',row.content));article.append(evidence);}
        const label=element('label','Estado del reporte ');const select=document.createElement('select');select.className='form-control';
        for(const value of ['pendiente','en_revision','cerrado']){const option=element('option',labels[value]);option.value=value;select.append(option);}
        select.value=row.status;label.append(select);article.append(label);
        select.addEventListener('change',async()=>{
          const previous=row.status;select.disabled=true;
          try{await request('/api/admin/reports/'+row.id+'/status',{status:select.value});status.textContent='Estado actualizado.';await refresh();}
          catch(error){select.value=previous;status.textContent=error.message;}
          finally{select.disabled=false;}
        });
        article.append(element('p','Aporte a la base: '+({pendiente:'Pendiente de revisión',aprobado:'Aprobado',rechazado:'Descartado'}[row.reviewStatus]||'Pendiente'),'knowledge-review-status'));
        if(row.indicators.length){
          const list=element('ul',undefined,'knowledge-candidates');
          row.indicators.forEach(item=>list.append(element('li',item.label)));article.append(list);
        }else article.append(element('p','No se extrajeron huellas del contenido. Este reporte sigue disponible para revisión.','field-help'));
        const actions=element('div',undefined,'knowledge-actions');
        for(const [decision,title] of [['aprobado','Aprobar señales'],['rechazado','Descartar aporte']]){
          const button=element('button',title,'secondary');button.type='button';button.dataset.review=decision;
          button.disabled=row.reviewStatus===decision||(decision==='aprobado'&&!row.indicators.length);
          button.addEventListener('click',async()=>{actions.querySelectorAll('button').forEach(item=>item.disabled=true);try{await request('/api/admin/reports/'+row.id+'/review',{decision});status.textContent=decision==='aprobado'?'Aporte aprobado. Las señales ya se consultan en nuevos análisis.':'Aporte descartado.';await refresh();}catch(error){status.textContent=error.message;button.disabled=false;}});
          actions.append(button);
        }
        article.append(actions);
      }else if(kind==='knowledge'){
        article.append(element('p',`${row.seed?'Base preventiva inicial':'Aporte de la comunidad'} · ${row.active?'Activa en los análisis':'Inactiva'}`));
        const button=element('button',row.active?'Desactivar señal':'Activar señal','secondary');button.type='button';button.dataset.indicatorId=row.id;
        button.addEventListener('click',async()=>{button.disabled=true;try{await request('/api/admin/knowledge/'+row.id+'/active',{active:!row.active});status.textContent=row.active?'Señal desactivada. Ya no influye en los nuevos análisis.':'Señal activada por el propietario.';await refresh();}catch(error){status.textContent=error.message;button.disabled=false;}});
        article.append(button);
      }else article.append(element('p',row.signals.length?row.signals.join(' '):'Ninguna regla detectó señales. No equivale a una verificación de seguridad.'));
      list.append(article);
    }
    byId(kind+'-prev').disabled=pages[kind]===0;
    byId(kind+'-next').disabled=pages[kind]+data.items.length>=data.total;
    byId(kind+'-page').textContent=data.total?`${pages[kind]+1}–${pages[kind]+data.items.length} de ${data.total}`:'0 registros';
  }
  async function refresh(){
    const current=++version;
    byId('admin-refresh').disabled=true;
    try{
      const [stats,reports,analyses,knowledge]=await Promise.all([
        request('/api/admin/stats'),
        request('/api/admin/reports?limit=10&offset='+pages.reports+'&status='+encodeURIComponent(byId('admin-filter').value)),
        request('/api/admin/analyses?limit=10&offset='+pages.analyses),
        request('/api/admin/knowledge?limit=10&offset='+pages.knowledge),
      ]);
      if(current!==version)return;
      const cards=byId('admin-stats');cards.replaceChildren();
      for(const [label,value] of [['Reportes',stats.reports.total],['Pendientes',stats.reports.pending||0],['Análisis',stats.analyses.total],['Señales activas',stats.knowledge.active]]){const card=element('div',undefined,'card');card.append(element('span',label),element('strong',String(value)));cards.append(card);}
      renderRecords('reports',reports);renderRecords('analyses',analyses);renderRecords('knowledge',knowledge);
      login.hidden=true;content.hidden=false;
    }catch(error){if(current===version||login.hidden===false)status.textContent=error.message;}
    finally{byId('admin-refresh').disabled=false;}
  }
  document.addEventListener('nexus:view',async event=>{
    if(event.detail!=='admin'){
      version++;clearPrivate();
      if(location.hash==='#propietario')history.replaceState(history.state,'',location.pathname+location.search);
      return;
    }
    status.textContent='';
    try{const health=await request('/api/health');if(!byId('view-admin').classList.contains('active'))return;if(health.owner.authenticated)await refresh();else{clearPrivate();byId('admin-password').focus();}}
    catch(error){status.textContent=error.message;}
  });
  login.addEventListener('submit',async event=>{
    event.preventDefault();const button=login.querySelector('button');if(button.disabled)return;button.disabled=true;status.textContent='Verificando acceso…';
    const password=byId('admin-password').value;byId('admin-password').value='';
    try{await request('/api/auth/login',{password});status.textContent='';if(byId('view-admin').classList.contains('active'))await refresh();document.dispatchEvent(new CustomEvent('nexus:auth',{detail:'admin'}));}
    catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  });
  byId('admin-refresh').addEventListener('click',()=>{status.textContent='';refresh();});
  byId('admin-filter').addEventListener('change',()=>{pages.reports=0;refresh();});
  for(const kind of ['reports','analyses','knowledge'])for(const direction of ['prev','next'])byId(kind+'-'+direction).addEventListener('click',()=>{pages[kind]=Math.max(0,pages[kind]+(direction==='next'?10:-10));refresh();});
  byId('admin-logout').addEventListener('click',async()=>{
    const button=byId('admin-logout');button.disabled=true;
    try{await request('/api/auth/logout',{});version++;clearPrivate();status.textContent='Sesión cerrada.';document.dispatchEvent(new CustomEvent('nexus:auth',{detail:'admin'}));}
    catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  });
  document.addEventListener('nexus:auth',async event=>{
    if(event.detail==='admin')return;
    version++;clearPrivate();
    if(byId('view-admin').classList.contains('active'))try{const health=await request('/api/health');if(health.owner.authenticated)await refresh();}catch(error){status.textContent=error.message;}
  });
  // Acceso directo sin un botón en la navegación pública; la API exige sesión.
  function syncOwnerRoute(){
    if(location.hash==='#propietario')showView('admin');
    else if(byId('view-admin').classList.contains('active'))showView('inicio');
  }
  window.addEventListener('hashchange',syncOwnerRoute);
  syncOwnerRoute();
})();
