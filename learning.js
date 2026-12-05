(() => {
  const byId=id=>document.getElementById(id);
  const status=byId('learning-status');
  let catalog=null,loading=null,quizIndex=0,answers=[],checked=false,resultVersion=0;
  let progress={lessons:[],quizDone:false};
  try{const saved=JSON.parse(localStorage.getItem('nexus-learning')||'null');if(saved&&Array.isArray(saved.lessons))progress={lessons:saved.lessons.filter(id=>typeof id==='string').slice(0,4),quizDone:saved.quizDone===true};}catch{}
  const element=(tag,text,className)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;};
  function save(){try{localStorage.setItem('nexus-learning',JSON.stringify(progress));}catch{status.textContent='Tu navegador no permite guardar el progreso. Puedes seguir aprendiendo durante esta visita.';}}
  function updateProgress(){
    byId('learning-progress').textContent=`${progress.lessons.length} de ${catalog.lessons.length} lecciones repasadas · ${progress.quizDone?'Práctica realizada':'Práctica pendiente'}`;
    document.querySelectorAll('[data-complete-lesson]').forEach(button=>{const done=progress.lessons.includes(button.dataset.completeLesson);button.textContent=done?'Repasado ✓':'Marcar como repasado';button.setAttribute('aria-pressed',String(done));});
  }
  function sourceLink(id){const source=catalog.sources.find(item=>item.id===id);const a=element('a','Consultar fuente');a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';return a;}
  function renderLessons(){
    byId('learning-lessons').replaceChildren(...catalog.lessons.map((lesson,index)=>{
      const details=element('details',undefined,'card learning-lesson');details.id='lesson-'+lesson.id;
      const summary=element('summary');summary.append(element('span',String(index+1).padStart(2,'0'),'lesson-number'),element('span',lesson.title),element('span',lesson.category,'lesson-category'));details.append(summary);
      const body=element('div',undefined,'lesson-body');body.append(element('p',lesson.why),element('blockquote',lesson.example));
      const steps=element('ol');lesson.steps.forEach(step=>steps.append(element('li',step)));body.append(steps,element('p','Tu próximo hábito: '+lesson.habit,'lesson-habit'));
      const footer=element('div',undefined,'lesson-footer');const button=element('button','Marcar como repasado','secondary');button.type='button';button.dataset.completeLesson=lesson.id;
      button.addEventListener('click',()=>{progress.lessons=progress.lessons.includes(lesson.id)?progress.lessons.filter(id=>id!==lesson.id):[...progress.lessons,lesson.id];save();updateProgress();});
      footer.append(button,sourceLink(lesson.source));body.append(footer);details.append(body);return details;
    }));
    byId('learning-sources').replaceChildren(...catalog.sources.map(source=>{const li=element('li');const a=element('a',source.title);a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';li.append(a);return li;}));
    updateProgress();
  }
  function renderQuestion(){
    checked=false;const question=catalog.quiz[quizIndex];const field=byId('quiz-question');field.replaceChildren();
    byId('quiz-feedback').replaceChildren();byId('quiz-next').hidden=true;byId('quiz-restart').hidden=true;
    byId('learning-quiz').hidden=false;byId('quiz-check').disabled=false;
    field.append(element('legend',`Situación ${quizIndex+1} de ${catalog.quiz.length}: ${question.question}`));
    question.options.forEach((option,index)=>{const label=element('label',undefined,'quiz-option');const input=document.createElement('input');input.type='radio';input.name='learning-answer';input.value=String(index);input.required=true;label.append(input,element('span',option));field.append(label);});
  }
  async function load(){
    if(catalog)return catalog;
    if(!loading)loading=(async()=>{
      status.textContent='Preparando tus lecciones…';byId('learning-retry').hidden=true;
      const response=await fetch('/api/education',{signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw new Error('No se pudo cargar el contenido educativo.');
      const data=await response.json();
      if(!Array.isArray(data.lessons)||!data.lessons.length||!Array.isArray(data.quiz)||!data.quiz.length||!Array.isArray(data.sources))throw new Error('El contenido educativo no está disponible.');
      catalog=data;progress.lessons=[...new Set(progress.lessons)].filter(id=>catalog.lessons.some(lesson=>lesson.id===id));
      renderLessons();renderQuestion();status.textContent='';return catalog;
    })().catch(error=>{status.textContent=error.name==='TimeoutError'?'La carga tardó demasiado. Puedes volver a intentar.':'No se pudieron cargar las lecciones. Abre NeXus desde el servidor y vuelve a intentar.';byId('learning-retry').hidden=false;throw error;}).finally(()=>{loading=null;});
    return loading;
  }
  async function openLesson(id){
    showView('aprender');await load();const detail=byId('lesson-'+id);if(!detail)return;
    detail.open=true;detail.querySelector('summary').focus({preventScroll:true});detail.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  document.addEventListener('nexus:view',event=>{if(event.detail==='aprender')load().catch(()=>{});});
  byId('learning-retry').addEventListener('click',()=>load().catch(()=>{}));
  byId('learning-reset').addEventListener('click',()=>{progress={lessons:[],quizDone:false};save();quizIndex=0;answers=[];if(catalog){updateProgress();renderQuestion();}});
  byId('learning-quiz').addEventListener('submit',event=>{
    event.preventDefault();if(!catalog||checked)return;
    const selected=byId('learning-quiz').querySelector('input:checked');if(!selected)return;
    const question=catalog.quiz[quizIndex];const correct=Number(selected.value)===question.correct;answers[quizIndex]=correct;checked=true;
    byId('quiz-check').disabled=true;byId('quiz-question').querySelectorAll('input').forEach(input=>input.disabled=true);
    const feedback=byId('quiz-feedback');feedback.replaceChildren(element('strong',correct?'Bien pensado.':'Puedes aprender de este intento.'),element('span',question.explanation));
    if(!correct)feedback.append(element('span','Una opción más segura: '+question.options[question.correct]));
    const review=element('button','Repasar la lección','hero-secondary');review.type='button';review.addEventListener('click',()=>openLesson(question.lessonId).catch(()=>{}));feedback.append(review);
    byId('quiz-next').hidden=false;byId('quiz-next').textContent=quizIndex===catalog.quiz.length-1?'Ver mi resultado':'Siguiente situación';byId('quiz-next').focus();
  });
  byId('quiz-next').addEventListener('click',()=>{
    if(!checked)return;
    if(quizIndex<catalog.quiz.length-1){quizIndex++;renderQuestion();byId('quiz-question').querySelector('input').focus();return;}
    progress.quizDone=true;save();updateProgress();byId('learning-quiz').hidden=true;byId('quiz-next').hidden=true;byId('quiz-restart').hidden=false;
    byId('quiz-feedback').replaceChildren(element('strong',`Práctica completada: ${answers.filter(Boolean).length} de ${catalog.quiz.length} decisiones acertadas.`),element('span','Puedes volver a practicar. Este ejercicio no certifica que reconozcas todos los fraudes.'));byId('quiz-restart').focus();
  });
  byId('quiz-restart').addEventListener('click',()=>{quizIndex=0;answers=[];renderQuestion();byId('quiz-question').querySelector('input').focus();});
  document.addEventListener('nexus:analysis-education',async event=>{
    const version=++resultVersion;const target=byId('result-lessons');target.textContent='Preparando pasos de prevención…';
    try{
      await load();if(version!==resultVersion)return;
      const ids=event.detail?.lessonIds||['pausa'];const selected=catalog.lessons.filter(lesson=>ids.includes(lesson.id));
      target.replaceChildren(...selected.map(lesson=>{const article=element('article',undefined,'result-lesson');article.append(element('h3',lesson.title),element('p',lesson.why),element('p',lesson.habit,'lesson-habit'));const button=element('button','Ver pasos de prevención','hero-secondary');button.type='button';button.dataset.lesson=lesson.id;button.addEventListener('click',()=>openLesson(lesson.id).catch(()=>{}));article.append(button);return article;}));
    }catch{if(version===resultVersion)target.textContent='Puedes abrir Aprender para repasar los pasos de prevención cuando vuelva la conexión.';}
  });
})();
