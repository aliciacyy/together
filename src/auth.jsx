import React, {useEffect, useState} from 'react';
import {createClient} from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const supabase = url && key ? createClient(url, key) : null;

export default function AuthGate({children}) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let mounted = true;
    const {data: {subscription}} = supabase.auth.onAuthStateChange((_event, next) => {
      if (mounted) { setSession(next); setLoading(false); }
    });
    supabase.auth.getSession().then(({data, error}) => {
      if (mounted) { setSession(data.session); setLoading(false); if (error) setMessage(error.message); }
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, []);

  async function submit(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const {error} = await supabase.auth.signInWithPassword({email, password});
      if (error) throw error;
    } catch (error) { setMessage(error.message || 'Something went wrong. Please try again.'); }
    finally { setBusy(false); }
  }

  if (loading) return <div className="auth-screen"><p>Loading your account…</p></div>;
  if (!supabase) return <div className="auth-screen"><div className="auth-card"><div className="brand"><span>♡</span>together</div><h1>Finish setting up sign-in</h1><p>Add your Supabase project URL and publishable key to the environment, then restart the app. See the README for instructions.</p></div></div>;
  if (!session) return <div className="auth-screen"><form className="auth-card" onSubmit={submit}><div className="brand"><span>♡</span>together</div><p className="eyebrow">YOUR SPACE FOR LITTLE MOMENTS</p><h1>Welcome back.</h1><p>Sign in to continue to your albums.</p><label className="field" htmlFor="auth-email">Email</label><input id="auth-email" type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/><label className="field" htmlFor="auth-password">Password</label><input id="auth-password" type="password" autoComplete="current-password" minLength={6} required value={password} onChange={e=>setPassword(e.target.value)}/>{message && <p className="auth-message" role="status">{message}</p>}<button className="primary auth-submit" disabled={busy}>{busy ? 'Please wait…' : 'Sign in'}</button></form></div>;
  return React.cloneElement(children, {email: session.user.email, onSignOut: async () => {sessionStorage.removeItem('together-google-drive-session'); sessionStorage.removeItem('together-google-drive-full-session'); const {error} = await supabase.auth.signOut(); if (error) setMessage(error.message);}, accountError: message});
}
