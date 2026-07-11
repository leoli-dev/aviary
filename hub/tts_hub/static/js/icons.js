// Lucide-style stroke icons from the Aviary design, as tiny components.
import { html } from "./h.js";

const I = (paths, fill = "none") => ({ size = 17 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 24 24" fill=${fill}
       stroke="currentColor" stroke-width="2.75"
       stroke-linecap="round" stroke-linejoin="round"
       dangerouslySetInnerHTML=${{ __html: paths }}></svg>`;

export const IcEngines = I('<rect width="20" height="8" x="2" y="2" rx="2" ry="2"></rect><rect width="20" height="8" x="2" y="14" rx="2" ry="2"></rect><line x1="6" x2="6.01" y1="6" y2="6"></line><line x1="6" x2="6.01" y1="18" y2="18"></line>');
export const IcStudio = I('<path d="M2 10v3"></path><path d="M6 6v11"></path><path d="M10 3v18"></path><path d="M14 8v7"></path><path d="M18 5v13"></path><path d="M22 10v3"></path>');
export const IcVoices = I('<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" x2="12" y1="19" y2="22"></line>');
export const IcHistory = I('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path><path d="M12 7v5l4 2"></path>');
export const IcSettings = I('<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path><circle cx="12" cy="12" r="3"></circle>');
export const IcRescan = I('<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"></path><path d="M21 3v5h-5"></path><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"></path><path d="M8 16H3v5"></path>');
export const IcHelp = I('<circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><path d="M12 17h.01"></path>');
export const IcLogs = I('<polyline points="4 17 10 11 4 5"></polyline><line x1="12" x2="20" y1="19" y2="19"></line>');
export const IcSliders = I('<line x1="21" x2="14" y1="4" y2="4"></line><line x1="10" x2="3" y1="4" y2="4"></line><line x1="21" x2="12" y1="12" y2="12"></line><line x1="8" x2="3" y1="12" y2="12"></line><line x1="21" x2="16" y1="20" y2="20"></line><line x1="12" x2="3" y1="20" y2="20"></line><line x1="14" x2="14" y1="2" y2="6"></line><line x1="8" x2="8" y1="10" y2="14"></line><line x1="16" x2="16" y1="18" y2="22"></line>');
export const IcWarn = I('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" x2="12" y1="9" y2="13"></line><line x1="12" x2="12.01" y1="17" y2="17"></line>');
export const IcInfo = I('<circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path>');
export const IcClock = I('<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>');
export const IcDownload = I('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" x2="12" y1="15" y2="3"></line>');
export const IcUpload = I('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" x2="12" y1="3" y2="15"></line>');
export const IcTrash = I('<path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>');
export const IcLoad = I('<polyline points="15 14 20 9 15 4"></polyline><path d="M4 20v-7a4 4 0 0 1 4-4h12"></path>');
export const IcPlay = ({ size = 16 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 24 24" fill="currentColor" style="margin-left:2px">
    <polygon points="6 3 20 12 6 21 6 3"></polygon></svg>`;
export const IcPause = ({ size = 16 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 24 24" fill="currentColor">
    <rect x="6" y="4" width="4" height="16" rx="1.5"></rect>
    <rect x="14" y="4" width="4" height="16" rx="1.5"></rect></svg>`;
export const IcStop = ({ size = 13 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2">
    <rect width="14" height="14" x="5" y="5" rx="2"></rect></svg>`;
export const IcStart = ({ size = 14 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor"
       stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <polygon points="6 3 20 12 6 21 6 3"></polygon></svg>`;

export const BirdMark = ({ size = 26 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 32 32">
    <g fill="none" stroke="#fff2eb" stroke-width="2.6" stroke-linecap="round"
       stroke-linejoin="round" transform="matrix(1 0 0 1.1 0 0.2)">
      <g transform="translate(1.5 3.8) scale(1.05)" stroke-width="2.48">
        <path d="M13 5.5h.01"></path>
        <path d="M2.8 14.5H9.5a6.3 6.3 0 0 0 6.3-6.3v-2.4a3.2 3.2 0 0 0-5.8-1.8L1.6 16.2"></path>
        <path d="M8 14.8v2.7"></path><path d="M11.2 14.6v2.9"></path>
      </g>
      <path d="M21 11.9a3 3 0 0 1 0 4.8"></path>
      <path d="M23.6 9.9a5.9 5.9 0 0 1 0 8.8"></path>
      <path d="M26.2 7.8a8.6 8.6 0 0 1 0 13"></path>
    </g>
  </svg>`;
