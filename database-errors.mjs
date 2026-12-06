/* Stable diagnostics: never expose SQL parameters, tokens or user records. */
export function databaseErrorCode(error){
 const parts=[];for(let e=error,n=0;e&&n<4;e=e.cause,n++)parts.push(String(e.message||''),String(e.code||''));const text=parts.join(' ');
 if(/daily.*row read limit|daily.*read.*limit/i.test(text))return 'DATABASE_DAILY_READ_LIMIT';
 if(/daily.*row write limit|daily.*write.*limit/i.test(text))return 'DATABASE_DAILY_WRITE_LIMIT';
 if(/7404|database.*not found|cannot find.*database/i.test(text))return 'DATABASE_NOT_FOUND';
 if(/7403|10000|authorization failure|not authorized/i.test(text))return 'DATABASE_ACCESS_ERROR';
 if(/prepare.*not a function|binding.*missing/i.test(text))return 'DATABASE_BINDING_MISSING';
 if(/maximum account storage|maximum DB size|database.*full|SQLITE_FULL|storage.*limit/i.test(text))return 'DATABASE_STORAGE_LIMIT';
 if(/overloaded|busy|locked|7429/i.test(text))return 'DATABASE_BUSY';
 if(/reset|network connection lost|disconnected|transient|timeout/i.test(text))return 'DATABASE_UNAVAILABLE';
 return null;
}
export function databaseRecovery(code){
 if(!['DATABASE_DAILY_READ_LIMIT','DATABASE_DAILY_WRITE_LIMIT'].includes(code))return {};
 const date=new Date();date.setUTCHours(24,0,0,0);return {retry_at:date.toISOString()};
}
export function safeDatabaseDetail(error){
 let message=String(error?.cause?.message||error?.message||'Unknown database failure');
 return message.replace(/data:[^\s]+/gi,'[data]').replace(/https?:\/\/\S+/gi,'[url]').replace(/[\w.+-]+@[\w.-]+/g,'[email]').replace(/[A-Za-z0-9_-]{28,}/g,'[value]').replace(/\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b[\s\S]*/i,'[SQL]').slice(0,400);
}
