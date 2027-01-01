import { initPage } from './common.js';
import { mountChat } from '../../chat-ui.js';

initPage();
mountChat(document.getElementById('chatRoot'), { variant: 'page' });
