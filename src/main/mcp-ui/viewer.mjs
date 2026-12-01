import validateSchema from 'mcp-view-validator';
import { createViewerBridge, isScenarioResultTool, readEnvelope } from './bridge.mjs';
import { parsePlanTime, formatPlanTime, poiPosition } from './model.mjs';
import { translate, supportedLocale } from './i18n.mjs';
import { colorFor } from './palette.mjs';
import { formatOperatingRange } from './gantt-label.mjs';
import { shortLocation, fitBandLabel, ganttDuration, ganttTicks, stageTimeRange } from './gantt-presentation.mjs';

const $ = (id) => document.getElementById(id);
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function startViewer({ kind, buildModel, validateSemantics, buildReplay, mapApi, createEngineerPicker, createGanttInteractions }) {
  const mapMode = kind === 'map';
  const viewRequestButton = mapMode ? 'open-gantt' : 'open-map';
  const state = {
    envelope:null, model:null, replay:null, input:null, expectedJob:null, boundVersion:null,
    engineerId:null, ticketId:null, ticketPhase:'service', route:null, missingEngineer:null, locale:'zh-CN', theme:'light', mode:'inline',
    sidebar:'agents', search:'', sidebarOpen:false, scroll:{left:0,top:0}, cursor:null,
    speed:1, playing:false, follow:false, connected:false, refreshing:false, error:null, stale:false, destroyed:false,
    map:null, mapKey:null, mapReady:false, mapError:null, mapLastSuccessfulStage:null, mapEpoch:0, frame:0, lastTick:null,
    viewRequest:null, intentText:'', intentStatus:null, inputApplied:false,
  };
  const t = (key) => translate(state.locale, key);
  const node = (tag, text, className) => { const el=document.createElement(tag); if(text!==undefined)el.textContent=String(text); if(className)el.className=className; return el; };
  const button = (text, click, className) => { const el=node('button',text,className);el.type='button';el.addEventListener('click',click);return el; };
  const label = (value) => value === null || value === undefined || value === '' ? t('none') : String(value);
  const nameOf = (agent) => agent ? agent.name || agent.id : t('unknown');
  const optional = (id, action) => { const el=$(id); if(el)action(el); return el; };
  const pair = (box,key,value) => box.append(node('dt',t(key)),node('dd',label(value),'result-detail-value'));
  const selectedAgent = () => state.model?.indexes.agents.get(state.engineerId);
  const selectedTicket = () => state.model?.indexes.tickets.get(state.ticketId);
  const displayAgents = () => {const agents=state.model?.agents;return agents==null?agents:agents.filter(agent=>agent.virtual!==true);};
  const engineerPicker=mapMode?createEngineerPicker({trigger:$('engineer'),panel:$('engineer-options'),onSelect:selectEngineer}):null;
  const ganttInteractions = createGanttInteractions?.($('gantt-chart'), $('gantt-scroll'), $('gantt-tooltip'));
  const bandMetrics = mapMode ? null : document.createElement('canvas').getContext('2d');
  const measureBandLabel = text => bandMetrics?.measureText(text).width ?? Infinity;

  function errorKey(error) {
    const code=error?.code||'';
    if(/AUTH|TOKEN|UNAUTHENTICATED/.test(code))return 'auth';
    if(/FORBIDDEN|ACCESS_DENIED|NOT_FOUND/.test(code))return 'denied';
    if(/TOOL_MISMATCH/.test(code))return 'wrongTool';
    if(/RESOURCE/.test(code))return 'resource';
    if(/VIEW_UNSUPPORTED/.test(code))return 'unsupportedView';
    if(/FULLSCREEN/.test(code))return 'fullscreenDenied';
    if(/CANCEL/.test(code))return 'canceledTool';
    if(/UNAVAILABLE/.test(code))return 'unavailable';
    if(/TOOL_FAILED|RATE_LIMITED|REQUEST_SCHEMA|RESULT_TOO_LARGE/.test(code))return 'businessError';
    if(/REFRESH_FAILED|CONNECTION_CLOSED|NOT_CONNECTED/.test(code))return 'networkError';
    if(/MODEL|ENVELOPE|IDENTITY|CONTRACT|SCHEMA|INPUT/.test(code))return 'invalidResult';
    return 'protocolError';
  }
  function tell(key,{stale=false}={}){state.error=key;state.stale=stale;renderNotice();}
  function renderNotice(){const el=$('notice');if(!el)return;el.hidden=!state.error&&!state.refreshing;el.dataset.error=String(Boolean(state.error));el.textContent=state.refreshing?t('refreshing'):state.error?`${state.stale?t('stale')+' · ':''}${t(state.error)}`:'';}
  function pause(){state.playing=false;state.lastTick=null;cancelAnimationFrame(state.frame);state.frame=0;optional('play',el=>{el.textContent=t('play');el.setAttribute('aria-pressed','false');});}
  function disposeMap(){state.mapEpoch++;state.map?.dispose();state.map=null;state.mapKey=null;state.mapReady=false;state.mapError=null;state.mapLastSuccessfulStage=null;}
  function clearIntent(){state.viewRequest=null;state.intentText='';state.intentStatus=null;}
  function clearData(){pause();disposeMap();clearIntent();state.envelope=null;state.model=null;state.replay=null;state.cursor=null;state.engineerId=null;state.ticketId=null;state.route=null;state.missingEngineer=null;state.search='';optional('search',el=>{el.value='';});}
  function resetSelection(){state.engineerId=null;state.ticketId=null;state.route=null;state.missingEngineer=null;state.cursor=null;state.scroll={left:0,top:0};state.search='';optional('search',el=>{el.value='';});}
  function handleError(error){if(state.destroyed)return;pause();if(error?.clearData){clearData();state.expectedJob=null;}tell(errorKey(error),{stale:!error?.clearData&&Boolean(state.envelope)&&!/FULLSCREEN/.test(error?.code||'')});render();}
  function acceptInput(input){if(state.destroyed)return;clearIntent();if(input.job_id!==state.expectedJob){clearData();resetSelection();state.expectedJob=input.job_id;state.inputApplied=false;state.error=null;}state.input=input;render();}
  function acceptResult(result,meta){
    if(state.destroyed||meta?.requestJobId&&state.expectedJob&&meta.requestJobId!==state.expectedJob)return;
    try{
      const envelope=readEnvelope(result,{viewKind:kind,expectedJobId:state.expectedJob||undefined,expectedVersionId:state.boundVersion||undefined,expectedToolName:bridge.getHostContext()?.toolInfo?.tool?.name,validateView:(value)=>validateSchema(value)&&validateSemantics(value)});
      const model=envelope.engine_view?buildModel(envelope.engine_view):null;
      if(model?.invalidIdentity)throw Object.assign(new Error('invalid'),{code:'MCP_UI_MODEL_INVALID',clearData:true});
      const changed=state.envelope?.job_id!==envelope.job_id;pause();if(changed){disposeMap();resetSelection();clearIntent();}
      state.envelope=envelope;state.model=model;state.replay=model&&buildReplay?buildReplay(model):null;state.expectedJob=envelope.job_id;state.boundVersion=envelope.scenario_version_id??envelope.image_version_id;state.error=null;state.stale=false;
      if(!state.inputApplied){state.engineerId=mapMode?envelope.engineer_id:null;state.inputApplied=true;}
      if(state.engineerId&&!model?.indexes.agents.has(state.engineerId)){state.missingEngineer=state.engineerId;state.engineerId=null;tell('engineerNotFound');}
      if(selectedAgent()?.virtual===true){state.engineerId=null;state.ticketId=null;state.route=null;}
      if(state.ticketId&&!model?.indexes.tickets.has(state.ticketId))state.ticketId=null;
      if(state.route&&(!model||!mapApi.buildMapScene(model,{agentId:state.engineerId,route:state.route}).lines.some(line=>line.selected)))state.route=null;
      render();if(mapMode)void syncMap({refresh:true,reload:Boolean(state.mapError)});
    }catch(error){handleError(error);}
  }
  function hostContext(context){
    if(state.destroyed)return;const oldMode=state.mode,oldLocale=state.locale;
    state.locale=supportedLocale(context.locale);state.theme=context.theme==='dark'?'dark':'light';state.mode=context.displayMode==='fullscreen'?'fullscreen':'inline';if(oldMode!==state.mode)engineerPicker?.close();
    if(oldMode!==state.mode)state.map?.closeEngineerOverlays();
    if(oldMode==='fullscreen'&&state.mode!=='fullscreen')pause();
    document.documentElement.lang=state.locale;document.documentElement.dataset.theme=state.theme;
    const colors={'--color-background-primary':'--surface','--color-background-secondary':'--surface-alt','--color-text-primary':'--ink','--color-text-secondary':'--muted','--color-border-primary':'--line'};
    for(const [host,local]of Object.entries(colors)){const value=context.styles?.variables?.[host];if(typeof value==='string'&&CSS.supports('color',value))document.documentElement.style.setProperty(local,value);else document.documentElement.style.removeProperty(local);}
    render();if(mapMode){if(oldLocale!==state.locale)void syncMap({refresh:true,reload:true});else state.map?.resize();}
  }
  const bridge=createViewerBridge({onInput:acceptInput,onResult:acceptResult,onHostContext:hostContext,onBootstrap:(active)=>{state.refreshing=active;render();},onError:handleError,onTeardown:cleanup},{viewKind:kind});

  function localize(){
    const labels={refresh:'refresh','engineer-label':'engineer','sidebar-toggle':'objects','fit-map-tip':'fit','side-agents':'agents','side-tickets':'tickets','search-label':'search','map-retry':'retryMap','playback-label':'playback',follow:'follow','speed-label':'speed','gantt-title':'ganttTitle','intent-label':'viewRequestText','copy-intent':'copyIntent'};
    for(const [id,key]of Object.entries(labels))optional(id,el=>{el.textContent=t(key);});
    optional('fullscreen',el=>{
      const label=t(state.mode==='fullscreen'?'exitFullscreen':'fullscreen');
      if(mapMode){
        el.setAttribute('aria-label',label);
        el.title=label;
      }else el.textContent=label;
    });
    optional('fit-map',el=>{el.setAttribute('aria-label',t('fit'));});
    optional('search',el=>{el.placeholder=t('search');});
    optional('map-canvas',el=>el.setAttribute('aria-label',t('mapLabel')));optional('gantt-scroll',el=>el.setAttribute('aria-label',`${t('chartLabel')} · ${t('localTime')}`));
  }
  function commonBusinessDate(agents) {
    const date = agents?.[0]?.date;
    return date && agents.every(agent => agent.date === date) ? date : null;
  }
  function renderEngineerSelect() {
    const el = $('engineer');
    if (!el) return;
    const agents = displayAgents();
    if (engineerPicker) {
      engineerPicker.update({agents,selectedId:state.engineerId||'',missingId:state.missingEngineer,allLabel:t('allEngineers'),missingLabel:t('missingReference')});
      return;
    }
    const sharedDate = state.mode === 'inline' && commonBusinessDate(agents);
    const options = [new Option(state.missingEngineer ? `${state.missingEngineer} · ${t('missingReference')}` : t('allEngineers'), '')];
    for (const agent of agents || []) {
      const suffix = !sharedDate && agent.date ? ' · ' + agent.date : '';
      options.push(new Option(nameOf(agent) + suffix, agent.id));
    }
    el.replaceChildren(...options);
    el.value = state.engineerId || '';
    el.disabled = !agents || state.missingEngineer != null;
  }
  function ticketOrder(ticket){const owner=state.model?.indexes.agents.get(ticket.agent),index=owner?.tickets?.indexOf(ticket.id);return Number.isInteger(index)&&index>=0?index+1:null;}
  function selectEngineer(id){if(state.model?.indexes.agents.get(id)?.virtual===true)return;pause();state.missingEngineer=null;state.engineerId=id||null;state.ticketId=null;state.route=null;state.cursor=null;state.error=null;render();if(mapMode){void syncMap({refresh:true});state.map?.fit();}}
  function selectTicket(id,ownerId=null,phase='service'){const ticket=state.model?.indexes.tickets.get(id);if(!ticket)return;state.route=null;state.ticketId=id;state.ticketPhase=phase;const agent=state.model.indexes.agents.get(ownerId||ticket.agent);if(agent&&agent.virtual!==true)state.engineerId=agent.id;pause();state.cursor=null;render();if(mapMode){void syncMap({refresh:true});state.map?.focus(poiPosition(state.model.indexes.pois.get(ticket.loc)));}}
  function swatch(id){const el=node('span',undefined,'swatch');el.style.setProperty('--agent-color',colorFor(id));el.setAttribute('aria-hidden','true');return el;}
  function ticketRow(id,index,ownerId){const ticket=state.model?.indexes.tickets.get(id),poi=ticket&&state.model.indexes.pois.get(ticket.loc);const row=button('',()=>selectTicket(id,ownerId),'ticket-row');row.dataset.focusKey=`ticket:${ownerId||''}:${id}`;row.setAttribute('aria-pressed',String(state.ticketId===id));row.append(node('span',index===null?'—':index+1,'number'));const copy=node('span',undefined,'row-copy');copy.append(node('span',id),node('small',ticket?`${poi?.name||t('none')} · ${label(ticket.start_service_time)} → ${label(ticket.departure_time)}`:t('missingReference')));row.append(copy);return row;}
  function renderDetails(box, visit) {
    if (!box) return;
    const ticket = selectedTicket(), agent = selectedAgent();
    const inline = box.id === 'inline-detail';
    const disclosure = box.querySelector('details');
    const sameTicket = Boolean(ticket && disclosure?.dataset.ticketId === ticket.id);
    const wasOpen = sameTicket && disclosure.open;
    const restoreFocus = sameTicket && disclosure.contains(document.activeElement);
    box.replaceChildren();
    box.classList.toggle('gantt-ticket-detail', !mapMode && Boolean(ticket));
    if (inline) box.hidden = !ticket && !agent;
    if (!ticket && !agent) {
      if (mapMode) box.append(node('p', t('choose'), 'muted'));
      return;
    }
    const dl = node('dl', undefined, 'detail-grid');
    if (!ticket) {
      box.append(node('h2', nameOf(agent), 'detail-heading'), dl);
      pair(dl, 'id', agent.id);
      pair(dl, 'date', agent.date);
      pair(dl, 'shift', agent.shift_start_time);
      if (!mapMode) pair(dl, 'shiftEnd', agent.shift_off_time);
      pair(dl, 'assigned', agent.tickets?.length);
      return;
    }
    const poi = state.model.indexes.pois.get(ticket.loc), owner = state.model.indexes.agents.get(ticket.agent);
    const address = poi?.address || poi?.name;
    if (inline) {
      box.append(node('h2', address || t('locationUnknown'), 'detail-heading'));
      const timing = ({start, end}) => `${stageTimeRange(start, end, owner?.date)} · ${ganttDuration(end-start, state.locale)}`;
      if (visit) box.append(node('p', `${t(visit.current.key)}  ${timing(visit.current)}`, 'gantt-stage-detail'));
      const details = node('details'), summary = node('summary', t('ticketDetails'));
      details.dataset.ticketId = ticket.id;
      details.open = wasOpen;
      details.append(summary, dl);
      box.append(details);
      pair(dl, 'id', ticket.id);
      for (const stage of visit?.stages || []) {
        if (stage.phase !== 'service') pair(dl, stage.key, timing(stage));
      }
      if (restoreFocus) summary.focus({preventScroll:true});
    } else {
      box.append(node('h2', ticket.id, 'detail-heading'), dl);
      if (!mapMode) pair(dl, 'address', address);
    }
    pair(dl, 'owner', ticket.agent === null || mapMode && owner?.virtual === true ? t('unassigned') : owner ? nameOf(owner) : t('missingReference'));
    pair(dl, 'sequence', ticketOrder(ticket));
    pair(dl, 'arrival', ticket.arrival_time);
    pair(dl, 'start', ticket.start_service_time);
    pair(dl, 'departure', ticket.departure_time);
    if (!mapMode) {
      const start = parsePlanTime(ticket.start_service_time), end = parsePlanTime(ticket.departure_time);
      pair(dl, 'duration', start !== null && end !== null && end >= start ? ganttDuration(end-start, state.locale) : null);
    }
    pair(dl, 'location', poi?.name || (ticket.loc ? t('missingReference') : null));
    if (mapMode) pair(dl, 'address', poi?.address);
  }
  function renderSidebar(){const box=$('sidebar');if(!box)return;const narrow=innerWidth<=700;box.hidden=state.mode!=='fullscreen'||(narrow&&!state.sidebarOpen);optional('sidebar-toggle',el=>{el.hidden=state.mode!=='fullscreen'||!narrow;el.setAttribute('aria-expanded',String(state.sidebarOpen));});for(const key of ['agents','tickets'])optional(`side-${key}`,el=>{el.setAttribute('aria-selected',String(state.sidebar===key));el.tabIndex=state.sidebar===key?0:-1;});const list=$('side-list');list.replaceChildren();const query=state.search.toLocaleLowerCase();if(!state.model){list.append(node('p',t('noResult'),'empty'));renderDetails($('side-detail'));return;}const values=state.sidebar==='agents'?displayAgents():state.model.tickets;if(values===null){list.append(node('p',t('unknownCollections'),'empty'));return;}if(state.sidebar==='agents'){for(const agent of values||[]){if(query&&!`${agent.id} ${agent.name||''}`.toLocaleLowerCase().includes(query))continue;const row=button('',()=>selectEngineer(agent.id),'ticket-row');row.setAttribute('aria-pressed',String(agent.id===state.engineerId));row.append(swatch(agent.id));const copy=node('span',undefined,'row-copy');copy.append(node('span',nameOf(agent)),node('small',`${label(agent.date)} · ${t('tickets')} ${agent.tickets?.length??t('unknown')}`));row.append(copy);list.append(row);}}else for(const ticket of values||[]){if(state.engineerId&&ticket.agent!==state.engineerId)continue;const poi=state.model.indexes.pois.get(ticket.loc);if(query&&!`${ticket.id} ${poi?.name||''}`.toLocaleLowerCase().includes(query))continue;const order=ticketOrder(ticket);list.append(ticketRow(ticket.id,order===null?null:order-1,ticket.agent));}if(!list.childNodes.length)list.append(node('p',t(query?'noMatch':'empty'),'empty'));renderDetails($('side-detail'));}

  function ganttAgents(){return(displayAgents()||[]).filter((agent)=>!state.engineerId||agent.id===state.engineerId);}
  function carIcon(){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d','M5 7l1.4-3h11.2L19 7m-14 0h14l2 4v7H3v-7l2-4Zm-2 5h18M6 15h2m8 0h2M5 18v3m14-3v3');
    svg.append(path);return svg;
  }
  function renderGantt(preserveGuide = false){
    const chart=$('gantt-chart'),scroll=$('gantt-scroll');if(!chart||!scroll)return;
    const focusKey=chart.contains(document.activeElement)?document.activeElement.dataset.focusKey:null;
    const compact = state.mode === 'inline';
    const previousGuide = preserveGuide && chart.querySelector('.gantt-tick[aria-pressed="true"]')?.dataset.focusKey;
    ganttInteractions.hideHint();
    const legend = $('gantt-legend'), legendParent = $(compact ? 'gantt-actions' : 'gantt-heading');
    if (legend.parentElement !== legendParent) legendParent.prepend(legend);
    legend.replaceChildren();
    for(const [phase,key]of[['service','service'],['travel','travel'],['wait','waitingPhase']]){
      const item=node('span',undefined,'gantt-phase-key'),mark=node('i',undefined,`gantt-key-${phase}`);
      mark.setAttribute('aria-hidden','true');item.append(mark,node('span',t(key)));legend.append(item);
    }
    chart.replaceChildren();
    if(!state.model){chart.append(node('p',state.envelope?t('noResult'):t('waiting'),'empty'));return;}
    const agents=ganttAgents(),times=[];
    for(const agent of agents){
      const shift=parsePlanTime(agent.shift_start_time);if(shift!==null&&agent.tickets?.length)times.push(shift);
      for(const id of agent.tickets||[]){const ticket=state.model.indexes.tickets.get(id);if(ticket)for(const key of['arrival_time','start_service_time','departure_time']){const value=parsePlanTime(ticket[key]);if(value!==null)times.push(value);}}
    }
    if(!times.length){chart.append(node('p',t('noSchedule'),'empty'));return;}
    const min=Math.min(...times),max=Math.max(...times),span=max-min,grid=node('div',undefined,'gantt-grid');
    const percent=time=>span===0?50:Math.max(0,Math.min(100,100*(time-min)/span));
    const head=node('div',undefined,'gantt-head'),column=node('div',undefined,'gantt-label');
    const sharedDate = compact && commonBusinessDate(agents);
    if (sharedDate) {
      const stamp = node('time', sharedDate, 'gantt-date');
      stamp.dateTime = sharedDate;
      column.append(node('span', t('engineer') + ' · ', 'sr-only'), stamp);
    } else column.textContent = t('engineer');
    const scale=node('div',undefined,'gantt-scale');
    head.append(column,scale);grid.append(head);chart.append(grid);
    const plotWidth = scale.getBoundingClientRect().width;
    const ticks = ganttTicks(min, max, compact ? plotWidth : Infinity);
    if (compact && bandMetrics) bandMetrics.font = getComputedStyle(scale).getPropertyValue('--gantt-band-font').trim();
    for (const {time, full, text} of ticks) {
      const tick = node(compact ? 'button' : 'span', text, 'gantt-tick');
      tick.title = full;
      tick.setAttribute('aria-label', full);
      tick.style.left = percent(time) + '%';
      scale.append(tick);
      if (compact) {
        tick.type = 'button';
        tick.dataset.focusKey = 'tick:' + time;
        const pinned = tick.dataset.focusKey === previousGuide;
        tick.setAttribute('aria-pressed', String(pinned));
        if (pinned) ganttInteractions.showGuide(tick);
      }
    }
    let selectedVisit = null;
    const bandLabels = [];
    for(const agent of agents){
      const row=node('div',undefined,'gantt-row'),caption=node('div',undefined,'gantt-label'),choose=button('',()=>selectEngineer(agent.id));
      choose.dataset.focusKey=`engineer:${agent.id}`;
      if (!compact) choose.append(swatch(agent.id));
      choose.append(node('span',nameOf(agent)));
      choose.title = nameOf(agent);
      choose.setAttribute('aria-label', [nameOf(agent), label(agent.date)].join(' · '));
      row.dataset.selected=String(state.engineerId===agent.id);
      const metadata=node('div',undefined,'gantt-meta');
      if (!sharedDate) {
        const stamp = node('time',label(agent.date),'gantt-date');
        if (agent.date) stamp.dateTime = agent.date;
        metadata.append(stamp);
        if (!compact) metadata.append(' · ');
      }
      const range=formatOperatingRange(agent,state.model.indexes.tickets,state.locale),rangeLabel=node('span',range.text,'gantt-range');
      rangeLabel.setAttribute('role','group');rangeLabel.setAttribute('aria-label',range.accessibleLabel);
      metadata.append(rangeLabel);caption.append(choose,metadata);row.append(caption);
      const track=node('div',undefined,'gantt-track');
      if (!compact) {
        for (const {time} of ticks) {
          const line = node('span', undefined, 'gantt-gridline');
          line.style.left = percent(time) + '%';
          line.setAttribute('aria-hidden', 'true');
          track.append(line);
        }
      }
      let previous=parsePlanTime(agent.shift_start_time);
      for(const [index,id]of(agent.tickets||[]).entries()){
        const ticket=state.model.indexes.tickets.get(id);if(!ticket)continue;
        const arrival=parsePlanTime(ticket.arrival_time),start=parsePlanTime(ticket.start_service_time),end=parsePlanTime(ticket.departure_time);
        if(arrival===null||start===null||end===null||start<arrival||end<start)continue;
        const stages=[];
        if (previous !== null && arrival > previous) stages.push({phase:'travel', key:'travel', start:previous, end:arrival});
        if (start > arrival) stages.push({phase:'waiting', key:'waitingPhase', start:arrival, end:start});
        const service = {phase:'service', key:'service', start, end};
        stages.push(service);
        const first = stages[0].start, duration = end-first;
        const poi=state.model.indexes.pois.get(ticket.loc),location=shortLocation(poi,{usePlaceName:compact})||t('locationUnknown');
        const fullLocation=poi?.address||poi?.name||t('locationUnknown');
        const group=node('div',undefined,'gantt-visit');
        group.style.left=`${percent(first)}%`;group.style.width=`${Math.max(0,percent(end)-percent(first))}%`;
        const selected = state.ticketId === ticket.id;
        group.dataset.selected = String(selected);
        if (selected) selectedVisit = {stages, current:stages.find(stage => stage.phase === state.ticketPhase) || service};
        for(const stage of stages){
          const {phase, key, start:a, end:b} = stage;
          const bar=button('',()=>selectTicket(ticket.id,agent.id,phase),'gantt-bar');
          bar.style.left=`${duration===0?0:100*(a-first)/duration}%`;bar.style.width=`${duration===0?0:100*(b-a)/duration}%`;
          bar.dataset.phase=phase;bar.dataset.zero=String(a===b);
          bar.dataset.focusKey=`stage:${agent.id}:${ticket.id}:${phase}`;
          bar.setAttribute('aria-pressed',String(selected && (!compact || selectedVisit.current === stage)));
          const description=`${index+1} · ${ticket.id} · ${fullLocation} · ${t(key)} · ${ganttDuration(b-a,state.locale)} · ${formatPlanTime(a)} → ${formatPlanTime(b)}`;
          bar.setAttribute('aria-label',description);
          if (compact && phase === 'service') {
            bar.dataset.serviceAddress = fullLocation;
            bar.dataset.serviceTime = stageTimeRange(a, b, agent.date);
          } else bar.title = description;
          if(phase==='service'&&a!==b){
            if (compact) bandLabels.push({bar, location});
            else bar.append(node('span',location,'gantt-location'),node('span',ganttDuration(b-a,state.locale),'gantt-duration'));
          }
          else if(phase==='travel'){
            const line=node('span',undefined,'gantt-travel-line');
            line.setAttribute('aria-hidden','true');bar.append(line);
            if (!compact) {
              const annotation=node('span',undefined,'gantt-travel-label');
              annotation.setAttribute('aria-hidden','true');
              annotation.append(carIcon(),node('span',ganttDuration(b-a,state.locale,true)));bar.append(annotation);
            }
          }else if(phase==='waiting'&&!compact)bar.append(node('span',`${t('waitingPhase')} ${ganttDuration(b-a,state.locale,true)}`,'gantt-wait-label'));
          group.append(bar);
        }
        track.append(group);previous=end;
      }
      if(Array.isArray(agent.tickets)&&!agent.tickets.length)track.append(node('span',t('noTickets'),'gantt-missing'));
      row.append(track);grid.append(row);
    }
    if (compact) {
      // A vertical scrollbar can narrow the plot once all engineers are present.
      // Read the actual intervals together before adding any labels.
      const widths = bandLabels.map(({bar}) => bar.getBoundingClientRect().width);
      for (const [i, {bar, location}] of bandLabels.entries()) {
        const caption = fitBandLabel(location, widths[i], measureBandLabel);
        if (caption) bar.append(node('span', caption, 'gantt-location'));
      }
    } else {
      let labelWidth=244;
      for(const metadata of grid.querySelectorAll('.gantt-meta')){
        const style=getComputedStyle(metadata.parentElement);
        labelWidth=Math.max(labelWidth,metadata.getBoundingClientRect().width+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight));
      }
      grid.style.setProperty('--gantt-label-width',`${Math.ceil(labelWidth)}px`);
      for(const bar of grid.querySelectorAll('.gantt-bar')){
        const width=bar.getBoundingClientRect().width;
        if(bar.dataset.phase==='service')bar.dataset.narrow=String(width<75);
        const wait=bar.querySelector('.gantt-wait-label');if(wait)wait.hidden=width<wait.scrollWidth+16;
        const travel=bar.querySelector('.gantt-travel-label');
        if(travel){const track=bar.closest('.gantt-track');if(travel.getBoundingClientRect().right>track.getBoundingClientRect().right){travel.style.left='auto';travel.style.right='0';}}
      }
    }
    if(focusKey)for(const el of grid.querySelectorAll('[data-focus-key]'))if(el.dataset.focusKey===focusKey){el.focus({preventScroll:true});break;}
    scroll.scrollLeft=state.scroll.left;scroll.scrollTop=state.scroll.top;
    return selectedVisit;
  }
  function selectRoute(item){
    if(!mapMode||!state.model)return;
    if(item){
      const candidate={engineerId:item.id,routeIndex:item.routeIndex};
      if(!Number.isSafeInteger(candidate.routeIndex)||candidate.routeIndex<0
          ||!mapApi.buildMapScene(state.model,{agentId:state.engineerId,route:candidate}).lines.some(line=>line.selected))return;
      if(isScenarioResultTool('map', state.envelope?.display_tool_name) && state.engineerId!==item.id){
        selectEngineer(item.id);
      }
      state.route=candidate;
    }else state.route=null;
    void syncMap({refresh:true});
  }
  function renderMapWarnings(scene){optional('map-warnings',box=>{box.textContent=(scene?.warnings||[]).map(t).join(' · ');box.hidden=!box.textContent;});}
  function mapMessage(){if(!state.envelope)return t(state.error==='noHost'?'noHost':'waiting');if(!state.model)return`${t(state.envelope.result_state)} · ${t('noResult')}`;const keys={MAP_SNAPSHOT_NOT_CONFIGURED:'mapConfig',MAP_SNAPSHOT_NO_GEOMETRY:'mapNoPoints',MAP_DISABLED:'mapDisabled',MAP_PROVIDER_MISMATCH:'mapMismatch',MAP_CONFIG:'mapConfig',MAP_NO_POINTS:'mapNoPoints',MAP_CSP_BLOCKED:'mapBlocked',MAP_LOAD_FAILED:'mapFailed',MAP_TIMEOUT:'mapTimeout',MAP_RESIZE_FAILED:'mapResizeFailed'};return state.mapError?`${t(keys[state.mapError]||'mapFailed')} · ${state.mapError}`:t('mapLoading');}
  function renderMapStatus(){optional('map-state',el=>{el.hidden=state.mapReady;});optional('map-message',el=>{el.textContent=mapMessage();});optional('map-diagnostic',el=>{const visible=Boolean(state.mapError&&state.mapLastSuccessfulStage);el.hidden=!visible;el.textContent=visible?`${t('mapDiagnosticStage')} ${state.mapLastSuccessfulStage} · ${t('mapDiagnosticCode')} ${state.mapError}`:'';});optional('map-retry',el=>{el.hidden=!state.model||!state.mapError;});optional('fit-map',el=>{el.disabled=!state.mapReady;});}
  async function syncMap({refresh=false,reload=false}={}){if(!mapMode||state.destroyed)return;if(!state.model||state.missingEngineer){renderMapWarnings(null);disposeMap();renderMapStatus();return;}const scene=mapApi.buildMapScene(state.model,{agentId:state.engineerId,ticketId:state.ticketId,route:state.route});renderMapWarnings(scene);const context=state.envelope.map_context,key=JSON.stringify([context,state.envelope.job_id,state.locale]);if(state.map&&state.mapKey===key&&!reload){if(refresh&&state.mapReady)state.map.update(scene);renderMapStatus();updatePlayback();return;}const viewport=state.map?.getViewport();disposeMap();state.mapKey=key;const epoch=state.mapEpoch;renderMapStatus();const map=new mapApi.MapView($('map-canvas'),{model:state.model,onSelect:(item)=>{if(item.kind==='agent')selectEngineer(item.id);else if(item.kind==='ticket')selectTicket(item.id);else if(item.kind==='route')selectRoute(item);else if(item.kind==='clear-route')selectRoute(null);},onDiagnostic:(diagnostic)=>{if(epoch!==state.mapEpoch)return;state.mapLastSuccessfulStage=diagnostic.lastSuccessfulStage;renderMapStatus();},onFailure:(error)=>{if(epoch!==state.mapEpoch)return;state.mapError=error.code;state.mapLastSuccessfulStage=error.lastSuccessfulStage||state.mapLastSuccessfulStage;state.mapReady=false;map.dispose();pause();renderMapStatus();updatePlayback();}});state.map=map;try{await map.mount(context,state.envelope.task.map_provider,scene,state.locale,context.renderer_id??state.envelope.image_version_id);if(state.destroyed||epoch!==state.mapEpoch){map.dispose();return;}state.mapReady=true;map.update(scene);if(viewport)map.setViewport(viewport);}catch(error){if(epoch===state.mapEpoch){
      // An asynchronous renderer failure is reported before disposal rejects
      // the still-pending mount with MAP_ABORTED. Preserve that first,
      // actionable error instead of replacing it with the cleanup signal.
      if(!state.mapError)state.mapError=error.code||'MAP_LOAD_FAILED';
      state.mapLastSuccessfulStage=error.lastSuccessfulStage||state.mapLastSuccessfulStage;state.mapReady=false;map.dispose();}}renderMapStatus();updatePlayback();}
  function replayRange(){const agents=(state.model?.analysis?.engineers||[]).filter(a=>a.replay_eligible&&(!state.engineerId||a.id===state.engineerId));return!agents.length?{start:null,end:null,ids:[]}:{start:Math.min(...agents.map(a=>parsePlanTime(a.replay_start))),end:Math.max(...agents.map(a=>parsePlanTime(a.replay_end))),ids:agents.map(a=>a.id)};}
  function updatePlayback(){if(!mapMode)return;const range=replayRange();optional('playback',el=>{el.hidden=state.mode!=='fullscreen';});const playable=range.start!==null&&state.mapReady,canFollow=playable&&Boolean(state.engineerId)&&range.ids.includes(state.engineerId);optional('playback-scope',el=>{el.textContent=t(playable?'eligible':'notPlayable');});optional('play',el=>{el.textContent=t(state.playing?'pause':'play');el.disabled=!playable||range.end===range.start;el.setAttribute('aria-pressed',String(state.playing));});optional('follow',el=>{if(!canFollow)state.follow=false;el.disabled=!canFollow;el.setAttribute('aria-pressed',String(state.follow));});if(range.start===null){optional('playback-time',el=>{el.textContent='—';});return;}state.cursor=Math.max(range.start,Math.min(range.end,state.cursor??range.start));optional('cursor',el=>{el.disabled=!playable;el.value=range.end===range.start?'0':String(Math.round((state.cursor-range.start)/(range.end-range.start)*1000));el.setAttribute('aria-valuetext',formatPlanTime(state.cursor));});optional('playback-time',el=>{el.textContent=formatPlanTime(state.cursor);});if(state.mode!=='fullscreen'&&state.mapReady)state.map.moveAgents([]);if(state.mode==='fullscreen'&&state.mapReady){const positions=state.replay.at(state.cursor,range.ids);state.map.moveAgents(positions);if(state.follow){const focus=positions.find(item=>item.id===state.engineerId);state.map.focus(focus?.position);}}}
  function playbackFrame(now){if(!state.playing||state.destroyed)return;const range=replayRange();if(range.start===null||!state.mapReady){pause();return;}if(state.lastTick!==null)state.cursor=Math.min(range.end,(state.cursor??range.start)+(now-state.lastTick)*state.speed);state.lastTick=now;updatePlayback();if(state.cursor>=range.end){pause();return;}state.frame=requestAnimationFrame(playbackFrame);}
  function togglePlay(){if(state.playing){pause();updatePlayback();return;}const range=replayRange();if(!state.mapReady||range.start===null||state.mode!=='fullscreen')return;if(state.cursor>=range.end)state.cursor=range.start;state.playing=true;state.lastTick=null;state.frame=requestAnimationFrame(playbackFrame);updatePlayback();}
  function placeMapViewRequest(action, feedback) {
    const fullscreen = state.mode === 'fullscreen';
    const footer = $('map-fullscreen-actions');
    if (footer.hidden === !fullscreen) return;
    const focused = document.activeElement;
    if (fullscreen) {
      footer.append(action, feedback);
    } else {
      $('fit-map').parentElement.before(action);
      $('map-toolbar').after(feedback);
    }
    footer.hidden = !fullscreen;
    if (focused === action || feedback.contains(focused)) focused.focus({ preventScroll: true });
  }
  function renderIntent(){
    const busy=Boolean(state.viewRequest);
    const action=$(viewRequestButton);
    const feedback=$('intent-status');
    const inlineMap=mapMode&&state.mode==='inline';
    const label=inlineMap?(busy?'sendingSchedule':'viewSchedule'):
      mapMode?(busy?'sendingGantt':'viewGantt'):(busy?'sendingMap':'viewMap');
    if(mapMode)placeMapViewRequest(action,feedback);
    action.disabled=!state.connected||!state.envelope;
    action.textContent=t(label);
    if(busy)action.setAttribute('aria-disabled','true');else action.removeAttribute('aria-disabled');
    feedback.hidden=!state.intentStatus;
    $('intent-result').textContent=state.intentStatus?t(state.intentStatus):'';
    $('intent-text').value=state.intentText;
  }
  async function openOtherView(){
    if(!state.connected||!state.envelope||state.viewRequest)return;
    const request={};
    state.viewRequest=request;
    state.intentText='';
    state.intentStatus=null;
    renderIntent();
    try {
      const result=await bridge.sendViewRequest(state.envelope,state.locale);
      if(state.viewRequest===request&&result&&result.status!=='sent'){
        state.intentText=result.text;
        state.intentStatus=result.status==='failed'?'viewRequestFailed':'viewRequestUnknown';
      }
    } finally {
      if(!state.destroyed&&state.viewRequest===request){state.viewRequest=null;renderIntent();}
    }
  }
  function render() {
    if (state.destroyed) return;
    localize();
    $('app').dataset.mode = state.mode;
    $('app').setAttribute('aria-busy', String(!state.envelope && !state.error));
    optional('refresh', el => {el.disabled = !state.connected || !state.envelope || state.refreshing;});
    optional('fullscreen', el => {
      const modes = bridge.getHostContext()?.availableDisplayModes || [];
      el.disabled = !state.connected || (!modes.includes('fullscreen') && state.mode !== 'fullscreen');
    });
    renderNotice();
    renderEngineerSelect();
    renderSidebar();
    if (mapMode) {
      if (!state.model) renderMapWarnings(null);
      renderMapStatus();
      updatePlayback();
    } else {
      const selectedVisit = renderGantt();
      renderDetails($('inline-detail'), selectedVisit);
    }
    renderIntent();
  }

  if(!mapMode)optional('engineer',el=>el.addEventListener('change',(event)=>selectEngineer(event.target.value)));
  optional('refresh',el=>el.addEventListener('click',async()=>{if(!state.envelope||state.refreshing)return;pause();state.refreshing=true;render();try{await bridge.refresh(state.envelope,{engineerId:mapMode?state.engineerId:undefined});}finally{state.refreshing=false;render();}}));
  optional('fullscreen',el=>el.addEventListener('click',()=>bridge.requestDisplayMode(state.mode==='fullscreen'?'inline':'fullscreen')));
  optional('fit-map',el=>el.addEventListener('click',()=>state.map?.fit()));optional('map-retry',el=>el.addEventListener('click',async()=>{if(!state.envelope||state.refreshing)return;pause();state.refreshing=true;render();try{await bridge.refresh(state.envelope,{engineerId:state.engineerId});}finally{state.refreshing=false;render();}}));
  $(viewRequestButton).addEventListener('click',openOtherView);
  const fitControl=$('fit-map')?.closest('.map-fit-control');
  const restoreFitTooltip=()=>{if(fitControl)delete fitControl.dataset.tooltipDismissed;};
  const dismissFitTooltip=event=>{if(event.key==='Escape'&&fitControl&&(fitControl.matches(':hover')||fitControl.contains(document.activeElement)))fitControl.dataset.tooltipDismissed='true';};
  if(fitControl){fitControl.addEventListener('mouseenter',restoreFitTooltip);$('fit-map').addEventListener('focus',restoreFitTooltip);document.addEventListener('keydown',dismissFitTooltip);}
  $('copy-intent').addEventListener('click',async()=>{
    const text=state.intentText;
    $('intent-text').select();
    try{await navigator.clipboard.writeText(text);}catch{if(!document.execCommand?.('copy'))return;}
    if(!state.destroyed&&state.intentText===text){state.intentStatus='copied';renderIntent();}
  });
  optional('gantt-scroll',el=>el.addEventListener('scroll',()=>{state.scroll={left:el.scrollLeft,top:el.scrollTop};}));
  optional('sidebar-toggle',el=>el.addEventListener('click',()=>{state.sidebarOpen=!state.sidebarOpen;renderSidebar();}));for(const key of['agents','tickets'])optional(`side-${key}`,el=>el.addEventListener('click',()=>{state.sidebar=key;renderSidebar();}));optional('search',el=>el.addEventListener('input',(event)=>{state.search=event.target.value;renderSidebar();}));
  optional('play',el=>el.addEventListener('click',togglePlay));optional('follow',el=>el.addEventListener('click',()=>{state.follow=!state.follow;updatePlayback();}));optional('speed',el=>el.addEventListener('change',(event)=>{state.speed=Number(event.target.value);}));optional('cursor',el=>el.addEventListener('input',(event)=>{pause();const range=replayRange();if(range.start===null)return;state.cursor=range.start+(range.end-range.start)*Number(event.target.value)/1000;updatePlayback();}));
  const visibility=()=>{if(document.hidden){pause();engineerPicker?.close();state.map?.closeEngineerOverlays();}};document.addEventListener('visibilitychange',visibility);const onResize=()=>{renderSidebar();if(!mapMode)renderGantt(true);else state.map?.resize();};window.addEventListener('resize',onResize);
  // The host owns available width; echoing the viewport width can repeatedly
  // subtract a sandbox proxy's scrollbar when the host applies it to the iframe.
  const resizeObserver=new ResizeObserver(()=>{if(state.destroyed)return;state.map?.resize();bridge.reportSize({height:$('app').getBoundingClientRect().height});});resizeObserver.observe($('app'));
  function cleanup(){if(state.destroyed)return;state.destroyed=true;ganttInteractions?.destroy();engineerPicker?.destroy();pause();disposeMap();clearIntent();resizeObserver.disconnect();document.removeEventListener('visibilitychange',visibility);document.removeEventListener('keydown',dismissFitTooltip);fitControl?.removeEventListener('mouseenter',restoreFitTooltip);optional('fit-map',el=>el.removeEventListener('focus',restoreFitTooltip));window.removeEventListener('resize',onResize);window.removeEventListener('pagehide',destroy);state.envelope=null;state.model=null;state.replay=null;$('app').replaceChildren();}
  function destroy(){cleanup();return bridge.destroy();}window.addEventListener('pagehide',destroy,{once:true});
  render();if(window.parent===window){tell('noHost');render();}else bridge.connect().then((connected)=>{if(state.destroyed)return;state.connected=connected;render();if(connected)bridge.reportSize({height:$('app').getBoundingClientRect().height});});
}
