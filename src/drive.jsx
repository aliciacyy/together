import React, { useEffect, useRef, useState } from 'react';
import { supabase } from './auth.jsx';
import { recordActivity } from './activity-service.js';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';

const CLIENT = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const KEY = import.meta.env.VITE_GOOGLE_API_KEY;
const PROJECT = import.meta.env.VITE_GOOGLE_PROJECT_NUMBER;
const ROOT = import.meta.env.VITE_GOOGLE_FOLDER_ID;
const FOLDER = 'application/vnd.google-apps.folder';
const SCOPE = 'https://www.googleapis.com/auth/drive';
const SESSION_KEY = 'together-google-drive-full-session';
const albumDate = (album) =>
  album.description?.match(
    /^Together album date: (\d{4}-\d{2}-\d{2})$/m,
  )?.[1] ||
  album.createdTime?.slice(0, 10) ||
  '';

function DateFilter({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null),
    trigger = useRef(null);
  const selected = value ? new Date(`${value}T12:00:00`) : undefined;
  const label = selected
    ? selected.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : 'Filter by date';
  useEffect(() => {
    if (!open) return;
    function outside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    function escape(event) {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  function choose(day) {
    if (!day) return;
    const pad = (n) => String(n).padStart(2, '0');
    onChange(
      `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`,
    );
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <div className="date-filter" ref={root}>
      <button
        type="button"
        ref={trigger}
        className="date-filter-trigger"
        data-selected={Boolean(selected)}
        aria-label={`Filter albums by date${selected ? `, ${label}` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M7 3v4M17 3v4M3 10h18" />
        </svg>
        <span>{label}</span>
      </button>
      {open && (
        <div
          className="date-filter-popover"
          role="dialog"
          aria-label="Choose album date"
        >
          <DayPicker
            mode="single"
            selected={selected}
            defaultMonth={selected}
            onSelect={choose}
            autoFocus
          />
        </div>
      )}
    </div>
  );
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing?.dataset.loaded) return resolve();
    const script = existing || document.createElement('script');
    script.addEventListener(
      'load',
      () => {
        script.dataset.loaded = 'true';
        resolve();
      },
      { once: true },
    );
    script.addEventListener(
      'error',
      () => reject(new Error('Could not load Google services.')),
      { once: true },
    );
    if (!existing) {
      script.src = src;
      document.head.appendChild(script);
    }
  });
}
async function request(token, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.json()).error?.message || '';
    } catch {}
    if (response.status === 401)
      throw new Error(
        'Your Google session expired. Disconnect and connect Google Drive again.',
      );
    throw new Error(
      detail ||
        `Google Drive request failed (${response.status}). Check your folder permissions.`,
    );
  }
  return response;
}
async function list(token, parent) {
  const result = [];
  let pageToken;
  do {
    const params = new URLSearchParams({
      q: `'${parent.replace(/'/g, "\\'")}' in parents and trashed = false`,
      fields:
        'nextPageToken,files(id,name,mimeType,description,createdTime,modifiedTime,capabilities(canTrash,canDelete))',
      pageSize: '100',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await (
      await request(
        token,
        `https://www.googleapis.com/drive/v3/files?${params}`,
      )
    ).json();
    result.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);
  return result;
}
async function createFolder(token, name, date) {
  return (
    await request(
      token,
      'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          mimeType: FOLDER,
          parents: [ROOT],
          description: `Together album date: ${date}`,
        }),
      },
    )
  ).json();
}
async function upload(token, folder, file) {
  const metadata = { name: file.name, parents: [folder] };
  const body = new FormData();
  body.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' }),
  );
  body.append('file', file);
  await request(
    token,
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true',
    { method: 'POST', body },
  );
}
function createPhotoCache() {
  const entries = new Map();
  let disposed = false;
  return {
    peek(file) {
      return entries.get(`${file.id}:${file.modifiedTime || ''}`)?.url || '';
    },
    get(token, file) {
      const key = `${file.id}:${file.modifiedTime || ''}`;
      if (entries.has(key)) return entries.get(key);
      const pending = request(
        token,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,
      )
        .then((response) => response.blob())
        .then((blob) => {
          if (disposed) throw new Error('Photo cache closed');
          const url = URL.createObjectURL(blob);
          pending.url = url;
          return url;
        })
        .catch((error) => {
          entries.delete(key);
          throw error;
        });
      entries.set(key, pending);
      return pending;
    },
    dispose() {
      disposed = true;
      for (const entry of entries.values())
        if (entry.url) URL.revokeObjectURL(entry.url);
      entries.clear();
    },
  };
}
function DriveImage({ token, file, cache, ...props }) {
  const [state, setState] = useState(() => ({
    url: cache.peek(file),
    error: false,
  }));
  useEffect(() => {
    let cancelled = false;
    setState({ url: cache.peek(file), error: false });
    cache
      .get(token, file)
      .then((url) => {
        if (!cancelled) setState({ url, error: false });
      })
      .catch(() => {
        if (!cancelled) setState({ url: '', error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [token, file.id, file.modifiedTime, cache]);
  return state.url ? (
    <img src={state.url} {...props} />
  ) : (
    <div className="drive-image-placeholder">
      {state.error ? 'Photo could not be loaded' : 'Loading photo…'}
    </div>
  );
}
function DriveCover({ token, album, cache, getPhotos }) {
  const [photo, setPhoto] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setPhoto(null);
    getPhotos(token, album.id)
      .then((items) => {
        if (!cancelled)
          setPhoto(
            items.find((item) => item.mimeType?.startsWith('image/')) || null,
          );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [album.id, getPhotos]);
  return (
    <div className="cover drive-cover">
      {photo && <DriveImage token={token} file={photo} cache={cache} alt="" />}
    </div>
  );
}
export default function DriveApp({ homeVersion = 0 }) {
  const [token, setToken] = useState(''),
    [albums, setAlbums] = useState([]),
    [active, setActive] = useState(null),
    [photos, setPhotos] = useState([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [creating, setCreating] = useState(false),
    [name, setName] = useState(''),
    [date, setDate] = useState(''),
    [files, setFiles] = useState([]),
    [viewer, setViewer] = useState(null),
    [playing, setPlaying] = useState(false);
  const [query, setQuery] = useState(''),
    [dateFilter, setDateFilter] = useState(''),
    [uploadProgress, setUploadProgress] = useState(null),
    [checkingConnection, setCheckingConnection] = useState(true),
    [editing, setEditing] = useState(false),
    [editName, setEditName] = useState(''),
    [editDate, setEditDate] = useState('');
  const [activityWarning, setActivityWarning] = useState('');
  async function logActivity(event) {
    try {await recordActivity(event)} catch {setActivityWarning('Your Drive change was saved, but it could not be added to Recent activity. Check activity access or your connection.')}
  }
  const photoLists = useRef(new Map());
  const [coverVersion, setCoverVersion] = useState(0);
  const getPhotosRef = useRef(null);
  if (!getPhotosRef.current)
    getPhotosRef.current = (accessToken, albumId) => {
      if (!photoLists.current.has(albumId)) {
        const pending = list(accessToken, albumId)
          .then((items) =>
            items.filter((item) => item.mimeType?.startsWith('image/')),
          )
          .catch((error) => {
            if (photoLists.current.get(albumId) === pending)
              photoLists.current.delete(albumId);
            throw error;
          });
        photoLists.current.set(albumId, pending);
      }
      return photoLists.current.get(albumId);
    };
  const getPhotos = getPhotosRef.current;
  useEffect(() => {
    if (!homeVersion) return;
    setActive(null);
    setPhotos([]);
    setPlaying(false);
    setViewer(null);
    setCreating(false);
    setEditing(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [homeVersion]);
  const refreshTimer = useRef(null);
  const cacheRef = useRef(null);
  if (!cacheRef.current) cacheRef.current = createPhotoCache();
  useEffect(
    () => () => {
      cacheRef.current.dispose();
    },
    [],
  );
  async function server(action, code) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw new Error('Please sign in again.');
    const response = await fetch('/api/drive-connection', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
        'X-Requested-With': 'Together',
      },
      body: JSON.stringify({ action, code }),
    });
    const data = await response.json();
    if (!response.ok) {
      const err = new Error(data.error || 'Could not connect to Google Drive.');
      err.status = response.status;
      throw err;
    }
    return data;
  }
  function useToken(data) {
    setToken(data.access_token);
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(
      async () => {
        try {
          useToken(await server('token'));
        } catch (err) {
          setToken('');
          setError(err.message);
        }
      },
      Math.max(10000, (data.expires_in - 120) * 1000),
    );
  }
  useEffect(() => {
    let cancelled = false;
    server('token')
      .then(async (data) => {
        const entries = await list(data.access_token, ROOT);
        if (!cancelled) {
          setAlbums(entries.filter((f) => f.mimeType === FOLDER));
          useToken(data);
        }
      })
      .catch((err) => {
        if (!cancelled && err.status !== 404) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setCheckingConnection(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(refreshTimer.current);
    };
  }, []);
  useEffect(() => {
    if (!playing || viewer === null || !photos.length) return;
    const timer = setInterval(
      () => setViewer((i) => (i + 1) % photos.length),
      3500,
    );
    return () => clearInterval(timer);
  }, [playing, viewer, photos.length]);
  async function connect() {
    setBusy(true);
    setError('');
    try {
      if (!CLIENT || !ROOT) throw new Error('Google Drive is not configured.');
      await loadScript('https://accounts.google.com/gsi/client');
      const client = window.google.accounts.oauth2.initCodeClient({
        client_id: CLIENT,
        scope: SCOPE,
        ux_mode: 'popup',
        prompt: 'consent',
        callback: async (response) => {
          if (response.error) {
            setError(`Google authorization failed: ${response.error}`);
            setBusy(false);
            return;
          }
          try {
            const data = await server('connect', response.code);
            const entries = await list(data.access_token, ROOT);
            setAlbums(entries.filter((f) => f.mimeType === FOLDER));
            useToken(data);
          } catch (err) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        },
        error_callback: () => {
          setError('Google sign-in was cancelled or blocked.');
          setBusy(false);
        },
      });
      client.requestCode();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  async function refreshAlbums(t = token) {
    setAlbums((await list(t, ROOT)).filter((f) => f.mimeType === FOLDER));
  }
  async function refreshAll() {
    setBusy(true);
    setError('');
    try {
      const updated = (await list(token, ROOT)).filter(
        (f) => f.mimeType === FOLDER,
      );
      photoLists.current.clear();
      cacheRef.current.dispose();
      cacheRef.current = createPhotoCache();
      setAlbums(updated);
      setCoverVersion((v) => v + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function openAlbum(album) {
    setBusy(true);
    setError('');
    try {
      const entries = await getPhotos(token, album.id);
      setPhotos(entries);
      setActive(album);
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const folder = await createFolder(token, name.trim(), date);
      await logActivity({event_type:'album_created',album_id:folder.id,album_title:folder.name});
      setCreating(false);
      setName('');
      setDate('');
      setFiles([]);
      if (files.length) setUploadProgress({ done: 0, total: files.length });
      let uploaded = 0;
      try {
        for (const [index, file] of files.entries()) {
          await upload(token, folder.id, file);
          uploaded++;
          setUploadProgress({ done: index + 1, total: files.length });
        }
      } finally {
        if (uploaded) await logActivity({event_type:'photos_added',album_id:folder.id,album_title:folder.name,photo_count:uploaded});
      }
      await refreshAlbums();
      await openAlbum(folder);
    } catch (err) {
      setError(
        `Could not complete the upload: ${err.message} Some files may already be in Drive. Refresh to check.`,
      );
      await refreshAlbums().catch(() => {});
    } finally {
      setUploadProgress(null);
      setBusy(false);
    }
  }
  async function add(e) {
    const selected = [...e.target.files];
    e.target.value = '';
    if (!selected.length) return;
    setBusy(true);
    setError('');
    let uploaded = 0;
    try {
      setUploadProgress({ done: 0, total: selected.length });
      for (const [index, file] of selected.entries()) {
        await upload(token, active.id, file);
        uploaded++;
        setUploadProgress({ done: index + 1, total: selected.length });
      }
    } catch (err) {
      setError(
        `Upload interrupted: ${err.message} Some files may already be in Drive.`,
      );
    } finally {
      if (uploaded) await logActivity({event_type:'photos_added',album_id:active.id,album_title:active.name,photo_count:uploaded});
      try {
        photoLists.current.delete(active.id);
        setPhotos(await getPhotos(token, active.id));
      } catch (err) {
        setError(err.message);
      }
      setUploadProgress(null);
      setBusy(false);
    }
  }
  async function editAlbum(e) {
    e.preventDefault();
    const title = editName.trim();
    if (!title) return;
    setBusy(true);
    setError('');
    try {
      const updated = await (
        await request(
          token,
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(active.id)}?supportsAllDrives=true&fields=id,name,mimeType,description,createdTime,modifiedTime`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: title,
              description: [
                ...(active.description || '')
                  .split('\n')
                  .filter(
                    (line) =>
                      line &&
                      !/^Together album date: \d{4}-\d{2}-\d{2}$/.test(line),
                  ),
                `Together album date: ${editDate}`,
              ].join('\n'),
            }),
          },
        )
      ).json();
      const titleChanged = title !== active.name;
      const dateChanged = editDate !== albumDate(active);
      if (titleChanged || dateChanged) await logActivity({event_type:'album_updated',album_id:updated.id,album_title:updated.name,details:{titleChanged,dateChanged,...(dateChanged ? {previousDate:albumDate(active) || null,newDate:editDate} : {})}});
      setActive(updated);
      setAlbums((items) =>
        items.map((item) =>
          item.id === updated.id ? { ...item, ...updated } : item,
        ),
      );
      setEditing(false);
    } catch (err) {
      setError(`Could not update album: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }
  async function remove(photo) {
    if (
      !window.confirm(
        `Move “${photo.name}” to Google Drive trash? This affects everyone sharing the folder.`,
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      await request(
        token,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(photo.id)}?supportsAllDrives=true`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true }),
        },
      );
      await logActivity({event_type:'photo_removed',album_id:active.id,album_title:active.name});
      const updated = photos.filter((f) => f.id !== photo.id);
      photoLists.current.set(active.id, Promise.resolve(updated));
      setPhotos(updated);
    } catch (err) {
      setError(`Could not remove photo: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="drive-page">
      {!active && (
        <div className="section-head">
          <div>
            <p className="eyebrow">SHARED MEMORIES</p>
          </div>
        </div>
      )}
      {activityWarning && <p role="alert" className="drive-error">{activityWarning} <button type="button" onClick={()=>setActivityWarning('')}>Dismiss</button></p>}
      {error && (
        <p role="alert" className="drive-error">
          {error}
        </p>
      )}
      {checkingConnection ? (
        <p role="status">Loading your albums…</p>
      ) : !token ? (
        <>
          <p>Connect your Google account to access your shared albums.</p>
          <button className="primary" disabled={busy} onClick={connect}>
            {busy ? 'Connecting…' : 'Connect Google Drive'}
          </button>
        </>
      ) : (
        <>
          {active ? (
            <>
              <button
                className="back"
                onClick={() => {
                  setActive(null);
                  setPhotos([]);
                  setPlaying(false);
                  setViewer(null);
                }}
              >
                <svg
                  className="back-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden="true"
                >
                  <path d="M19 12H5m0 0 6-6m-6 6 6 6" />
                </svg>
                <span>Back to albums</span>
              </button>
              <div className="album-heading">
                <div>
                  <h1>{active.name}</h1>
                  <p>
                    {albumDate(active) || 'Google Drive album'} ·{' '}
                    {photos.length} photos
                  </p>
                </div>
                <div className="album-actions album-detail-actions">
                  <label className="secondary action-add" title="Add photos">
                    <svg
                      className="album-action-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <rect x="3" y="4" width="18" height="16" rx="2" />
                      <circle cx="8" cy="9" r="1.5" />
                      <path d="m4 17 5-5 4 4 2-2 5 4M18 6v6M15 9h6" />
                    </svg>
                    <span className="album-action-text">Add photos</span>
                    <input
                      type="file"
                      aria-label="Add photos"
                      accept="image/*"
                      multiple
                      className="album-file-input"
                      disabled={busy}
                      onChange={add}
                    />
                  </label>
                  <button
                    className="secondary action-edit"
                    aria-label="Edit album"
                    title="Edit album"
                    disabled={busy}
                    onClick={() => {
                      setError('');
                      setEditName(active.name);
                      setEditDate(albumDate(active));
                      setEditing(true);
                    }}
                  >
                    <svg
                      className="album-action-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <path d="M4 20h4l11-11-4-4L4 16v4ZM13.5 6.5l4 4M18 4l2 2" />
                    </svg>
                    <span className="album-action-text">Edit album</span>
                  </button>
                  <button
                    className="secondary action-slideshow"
                    aria-label="Start slideshow"
                    title="Start slideshow"
                    disabled={!photos.length || busy}
                    onClick={() => {
                      setViewer(0);
                      setPlaying(true);
                    }}
                  >
                    <svg
                      className="album-action-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <path d="m8 5 11 7-11 7V5Z" />
                    </svg>
                    <span className="album-action-text">Start slideshow</span>
                  </button>
                </div>
              </div>
      {busy &&
            (uploadProgress ? (
              <div className="upload-progress" role="status">
                <p>
                  Uploading photos: {uploadProgress.done} of{' '}
                  {uploadProgress.total}
                </p>
                <progress
                  value={uploadProgress.done}
                  max={uploadProgress.total}
                  aria-label="Photo upload progress"
                />
                <small>
                  Progress updates as each photo finishes uploading.
                </small>
              </div>
            ) : (
              <p role="status">Working with Google Drive…</p>
            ))}
              <div className="album-grid">
                {photos.map((photo, i) => (
                  <div className="photo-item" key={photo.id}>
                    <button
                      className="photo-tile"
                      onClick={() => setViewer(i)}
                      aria-label={`Open ${photo.name}`}
                    >
                      <DriveImage
                        token={token}
                        file={photo}
                        cache={cacheRef.current}
                        alt={photo.name}
                      />
                    </button>
                    <details className="photo-menu">
                      <summary aria-label={`Photo options for ${photo.name}`}>
                        ⋯
                      </summary>
                      <div className="photo-menu-list">
                        <button
                          disabled={busy}
                          onClick={(e) => {
                            e.currentTarget
                              .closest('details')
                              .removeAttribute('open');
                            remove(photo);
                          }}
                        >
                          Remove photo
                        </button>
                      </div>
                    </details>
                  </div>
                ))}
              </div>
              {!photos.length && <p>No accessible photos in this album.</p>}
            </>
          ) : (
            <>
              <div className="drive-toolbar">
                <div className="tools">
                  <div className="search-field">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <circle cx="10.5" cy="10.5" r="6.5" />
                      <path d="m15.5 15.5 4 4" />
                    </svg>
                    <input
                      className="search"
                      type="search"
                      placeholder="Search album title"
                      aria-label="Search album title"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <DateFilter value={dateFilter} onChange={setDateFilter} />
                </div>
                <div className="album-actions">
                  <button
                    className="primary"
                    aria-label="Create album"
                    title="Create album"
                    disabled={busy}
                    onClick={() => setCreating(true)}
                  >
                    <svg
                      className="toolbar-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <path d="M12 4v16M4 12h16" />
                    </svg>
                    <span className="toolbar-label">Create album</span>
                  </button>
                  <button
                    className="secondary"
                    aria-label="Refresh albums"
                    title="Refresh albums"
                    disabled={busy}
                    onClick={refreshAll}
                  >
                    <svg
                      className="toolbar-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <path d="M20 7v5h-5M4 17v-5h5M5 10a7 7 0 0 1 12-3l3 5M19 14a7 7 0 0 1-12 3l-3-5" />
                    </svg>
                    <span className="toolbar-label">Refresh</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Clear filters"
                    title="Clear filters"
                    className="secondary clear-filters"
                    disabled={!query && !dateFilter}
                    onClick={() => {
                      setQuery('');
                      setDateFilter('');
                    }}
                  >
                    <svg
                      className="toolbar-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <path d="M4 5h16l-6 7v5l-4 2v-7L4 5ZM17 16l4 4m0-4-4 4" />
                    </svg>
                    <span className="toolbar-label">Clear filters</span>
                  </button>
                </div>
              </div>
      {busy &&
            (uploadProgress ? (
              <div className="upload-progress" role="status">
                <p>
                  Uploading photos: {uploadProgress.done} of{' '}
                  {uploadProgress.total}
                </p>
                <progress
                  value={uploadProgress.done}
                  max={uploadProgress.total}
                  aria-label="Photo upload progress"
                />
                <small>
                  Progress updates as each photo finishes uploading.
                </small>
              </div>
            ) : (
              <p role="status">Working with Google Drive…</p>
            ))}
              <div className="grid drive-albums">
                {albums
                  .filter(
                    (album) =>
                      album.name
                        .toLowerCase()
                        .includes(query.trim().toLowerCase()) &&
                      (!dateFilter || albumDate(album) === dateFilter),
                  )
                  .sort((a, b) => albumDate(b).localeCompare(albumDate(a)))
                  .map((album) => (
                    <button
                      className="card drive-album"
                      key={album.id}
                      onClick={() => openAlbum(album)}
                    >
                      <DriveCover
                        key={`${album.id}-${coverVersion}`}
                        getPhotos={getPhotos}
                        token={token}
                        album={album}
                        cache={cacheRef.current}
                      />
                      <div className="card-info">
                        <h3>{album.name}</h3>
                        <p>{albumDate(album) || 'Google Drive folder'}</p>
                      </div>
                    </button>
                  ))}
              </div>
              {!albums.length ? (
                <p>No accessible albums yet.</p>
              ) : (
                !albums.some(
                  (album) =>
                    album.name
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()) &&
                    (!dateFilter || albumDate(album) === dateFilter),
                ) && <p>No albums match your search or date. </p>
              )}
            </>
          )}

        </>
      )}
      {editing && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setEditing(false);
          }}
        >
          <form
            className="modal dialog"
            onSubmit={editAlbum}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-album-heading"
          >
            <h2 id="edit-album-heading">Edit album</h2>
            <label className="field" htmlFor="edit-album-name">
              Album title
            </label>
            <input
              id="edit-album-name"
              type="text"
              required
              maxLength="80"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <label className="field" htmlFor="edit-album-date">
              Date
            </label>
            <input
              id="edit-album-date"
              type="date"
              required
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
            />
            {error && <p role="alert">{error}</p>}
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}
      {creating && (
        <div className="overlay">
          <form className="modal dialog" onSubmit={create}>
            <h2>A new chapter</h2>
            <label className="field" htmlFor="drive-name">
              Album title
            </label>
            <input
              id="drive-name"
              type="text"
              required
              maxLength="80"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <label className="field" htmlFor="drive-date">
              Date
            </label>
            <input
              id="drive-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <label className="field" htmlFor="drive-files">
              Photos
            </label>
            <input
              id="drive-files"
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setFiles([...e.target.files])}
            />
            <div className="notice">
              Photos will be uploaded to the shared Google Drive folder.
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setCreating(false)}
              >
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                Create album
              </button>
            </div>
          </form>
        </div>
      )}
      {viewer !== null && photos[viewer] && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
        >
          <div className="lightbox-top">
            <span>
              {viewer + 1} / {photos.length}
            </span>
            <button
              onClick={() => {
                setViewer(null);
                setPlaying(false);
              }}
              aria-label="Close photo viewer"
            >
              ×
            </button>
          </div>
          <div className="lightbox-body">
            <button
              className="photo-nav"
              onClick={() =>
                setViewer((viewer - 1 + photos.length) % photos.length)
              }
              aria-label="Previous photo"
            >
              ‹
            </button>
            <DriveImage
              key={photos[viewer].id}
              token={token}
              file={photos[viewer]}
              cache={cacheRef.current}
              alt={photos[viewer].name}
            />
            <button
              className="photo-nav"
              onClick={() => setViewer((viewer + 1) % photos.length)}
              aria-label="Next photo"
            >
              ›
            </button>
          </div>
          <div className="lightbox-controls">
            <button onClick={() => setPlaying(!playing)}>
              {playing ? '❚❚ Pause slideshow' : '▶ Play slideshow'}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
