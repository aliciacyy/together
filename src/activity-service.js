import {supabase} from './auth.jsx';

export async function recordActivity(event) {
  const {error} = await supabase.from('activity_log').insert(event);
  if (error) throw error;
}

export async function loadActivity() {
  const {data: {user}, error: userError} = await supabase.auth.getUser();
  if (userError || !user) throw new Error('Please sign in again to view activity.');
  const {data: member, error: memberError} = await supabase.from('activity_members').select('user_id').eq('user_id',user.id).maybeSingle();
  if (memberError) throw new Error('Could not check activity access. Please try again.');
  if (!member) throw new Error('This account has not been added to the activity log. Add it to activity_members in Supabase.');
  const {data, error} = await supabase.from('activity_log').select('id,created_at,actor_id,event_type,album_title,photo_count,details').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100);
  if (error) throw new Error('Could not load activity. Please try again.');
  return {events:data, userId:user.id};
}
