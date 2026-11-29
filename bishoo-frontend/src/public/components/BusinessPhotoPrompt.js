/**
 * BusinessPhotoPrompt — shown only to the owner of a business profile that has no picture yet.
 * Uploads through the same /upload/images route as moments, then saves it as the profile photo.
 * Visitors never see it; a business without a picture shows its initials instead.
 */
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/api';

const B = '#2563EB';

const BusinessPhotoPrompt = ({ profileId, onSaved }) => {
  const { t } = useTranslation();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setBusy(true);
      setError('');
      const form = new FormData();
      form.append('files', file);
      const up = await api.post('/upload/images', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      const url = up.data?.urls?.[0];
      if (!url) throw new Error('upload_failed');
      await api.patch(`/commerce-profiles/${profileId}`, { photoUrl: url });
      if (onSaved) onSaved(url);
    } catch {
      setError(t('business_photo.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="status" data-testid="business-photo-prompt"
      style={{ margin:'12px 16px 0', padding:'14px 16px', borderRadius:14, border:`1px solid ${B}33`, background:'#EFF6FF',
        display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
      <div style={{ minWidth:0, flex:'1 1 200px' }}>
        <div style={{ fontWeight:800, fontSize:15, color:'#0f172a' }}>{t('business_photo.title')}</div>
        <div style={{ fontSize:13, color:'#475569', marginTop:2 }}>{t('business_photo.desc')}</div>
        {error && <div style={{ fontSize:13, color:'#DC2626', marginTop:6 }}>{error}</div>}
      </div>
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}
        style={{ height:38, padding:'0 16px', borderRadius:19, border:'none', background:B, color:'#fff', fontWeight:700,
          fontSize:14, cursor: busy ? 'default' : 'pointer', fontFamily:'inherit', opacity: busy ? 0.6 : 1 }}>
        {busy ? t('business_photo.saving') : t('business_photo.add')}
      </button>
      <input ref={inputRef} type="file" accept="image/*" onChange={pick} style={{ display:'none' }} />
    </div>
  );
};

export default BusinessPhotoPrompt;
