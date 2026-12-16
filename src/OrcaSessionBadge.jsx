import React from 'react';

export default function OrcaSessionBadge({count}){
  if(!count)return null;
  const label=`Orcaセッション ${count}件を紐付け済み`;
  return <span className="orca-session-badge" role="img" aria-label={label} title={label}>
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="m9 15 6-6m-5 0 2-2a4 4 0 0 1 6 6l-2 2m-2 0-2 2a4 4 0 0 1-6-6l2-2"/>
    </svg>Orca
  </span>;
}
