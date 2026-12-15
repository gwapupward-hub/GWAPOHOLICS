import {handleSession} from '../server/http.mjs';
import {readBetaAccess,betaUnavailable} from '../server/beta-access.mjs';
export default async function handler(req,res){
 // Founder-only beta (EA-02F): when GWAP_BETA_MODE is set, only invited Telegram IDs get a session; bad config fails closed.
 let betaAllowedUserIds;
 try{betaAllowedUserIds=readBetaAccess(process.env)}catch{betaUnavailable(res);return}
 return handleSession(req,res,{botToken:process.env.TELEGRAM_BOT_TOKEN,sessionSecret:process.env.GWAP_SESSION_SECRET,betaAllowedUserIds});
}
