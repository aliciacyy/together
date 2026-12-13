import {createClient} from '@supabase/supabase-js';
import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';

const ORIGIN = 'https://together-react-green.vercel.app';
const SCOPE = 'https://www.googleapis.com/auth/drive';
function encryptionKey() {
  const key = Buffer.from(process.env.DRIVE_TOKEN_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) throw new Error('Invalid server configuration');
  return key;
}
function encrypt(value) {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv);
  const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),encrypted].map(x=>x.toString('base64url')).join('.');
}
function decrypt(value) {
  const [iv,tag,data]=value.split('.').map(x=>Buffer.from(x,'base64url'));
  const cipher=createDecipheriv('aes-256-gcm',encryptionKey(),iv);cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data),cipher.final()]).toString('utf8');
}
async function exchange(params) {
  const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...params,client_id:process.env.GOOGLE_CLIENT_ID,client_secret:process.env.GOOGLE_CLIENT_SECRET})});
  const data=await response.json();
  if(!response.ok) {const error=new Error('Google authorization needs to be renewed.');error.code=data.error;throw error;}
  return data;
}
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  if(req.headers.origin!==ORIGIN || req.headers['x-requested-with']!=='Together')return res.status(403).json({error:'Invalid request origin'});
  try {
    const supabaseUrl=process.env.SUPABASE_URL, serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!supabaseUrl || !serviceKey || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET)throw new Error('Server configuration incomplete');
    encryptionKey();
    const bearer=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if(!bearer)return res.status(401).json({error:'Please sign in again.'});
    const client=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user},error:authError}=await client.auth.getUser(bearer);
    if(authError || !user)return res.status(401).json({error:'Please sign in again.'});
    const table=client.from('google_drive_connections');
    if(req.body?.action==='disconnect') {
      const {error}=await table.delete().eq('user_id',user.id);if(error)throw error;
      return res.status(200).json({ok:true});
    }
    if(req.body?.action==='connect') {
      if(typeof req.body.code!=='string' || req.body.code.length>4096)return res.status(400).json({error:'Invalid authorization code.'});
      const tokens=await exchange({code:req.body.code,grant_type:'authorization_code',redirect_uri:ORIGIN});
      if(!tokens.scope?.split(' ').includes(SCOPE))return res.status(403).json({error:'Drive access was not granted.'});
      if(!tokens.refresh_token)return res.status(400).json({error:'Google did not provide a refresh token. Remove the app in Google account connections and connect again.'});
      const {error}=await table.upsert({user_id:user.id,encrypted_refresh_token:encrypt(tokens.refresh_token),updated_at:new Date().toISOString()});if(error)throw error;
      return res.status(200).json({access_token:tokens.access_token,expires_in:tokens.expires_in});
    }
    if(req.body?.action==='token') {
      const {data,error}=await table.select('encrypted_refresh_token').eq('user_id',user.id).maybeSingle();if(error)throw error;
      if(!data)return res.status(404).json({error:'Connect Google Drive to get started.'});
      const tokens=await exchange({refresh_token:decrypt(data.encrypted_refresh_token),grant_type:'refresh_token'});
      return res.status(200).json({access_token:tokens.access_token,expires_in:tokens.expires_in});
    }
    return res.status(400).json({error:'Invalid action.'});
  } catch(error) {
    if(error.code==='invalid_grant')return res.status(401).json({error:'Google access expired or was revoked. Connect Google Drive again.'});
    console.error('Drive connection error',error.code || error.name);
    return res.status(500).json({error:'Could not connect to Google Drive. Check server configuration and try again.'});
  }
}
