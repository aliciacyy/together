import React, {useEffect, useState} from 'react';
import {loadActivity} from './activity-service.js';

const formatDate = value => {if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null; const parsed = new Date(`${value}T12:00:00`); return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'});};
const descriptions = {
  album_created: event => <>created the album <strong>{event.album_title}</strong></>,
  album_updated: event => <>updated {event.details?.titleChanged && event.details?.dateChanged ? 'the title and date' : event.details?.titleChanged ? 'the title' : event.details?.dateChanged ? 'the date' : 'the details'} of <strong>{event.album_title}</strong>{event.details?.dateChanged && formatDate(event.details?.newDate) && <> {formatDate(event.details?.previousDate) ? <>from <strong>{formatDate(event.details.previousDate)}</strong> to </> : 'to '}<strong>{formatDate(event.details.newDate)}</strong></>}</>,
  photos_added: event => <>added {event.photo_count} {event.photo_count === 1 ? 'photo' : 'photos'} to <strong>{event.album_title}</strong></>,
  photo_removed: event => <>removed a photo from <strong>{event.album_title}</strong></>,
};
const icons={album_created:'＋',album_updated:'✎',photos_added:'▧',photo_removed:'−'};
export default function ActivityPage({onBack}) {
  const [state,setState]=useState({loading:true, events:[], userId:'',error:''});
  const [version,setVersion]=useState(0);
  useEffect(()=>{let cancelled=false;setState(current=>({...current,loading:true,error:''}));loadActivity().then(result=>{if(!cancelled)setState({loading:false,...result,error:''})}).catch(error=>{if(!cancelled)setState(current=>({...current,loading:false,error:error.message}))});return()=>{cancelled=true}},[version]);
  return <main className="drive-page activity-page">
    <button className="back" onClick={onBack}><svg className="back-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M19 12H5m0 0 6-6m-6 6 6 6"/></svg><span>Back to albums</span></button>
    <section className="activity-preview" aria-labelledby="activity-title">
      <div className="activity-preview-header"><h1 id="activity-title">Recent activity</h1><button type="button" className="activity-toggle" disabled={state.loading} onClick={()=>setVersion(v=>v+1)}>Refresh</button></div>
      <div className="activity-examples">
        {state.loading?<p role="status">Loading activity…</p>:state.error?<p role="alert">{state.error}</p>:state.events.length===0?<p>No activity yet. New changes made in Together will appear here.</p>:<ol className="activity-list">{state.events.map(event=><li key={event.id}><span className="activity-event-icon" aria-hidden="true">{icons[event.event_type]||'•'}</span><div><p><strong>{event.actor_id===state.userId?'You':event.actor_id?'Your partner':'A former member'}</strong> {descriptions[event.event_type]?.(event) || 'updated an album'}</p><time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</time></div></li>)}</ol>}
        {!state.loading && !state.error && state.events.length===100 && <p className="activity-example-note">Showing the 100 most recent entries.</p>}
      </div>
    </section>
  </main>;
}
