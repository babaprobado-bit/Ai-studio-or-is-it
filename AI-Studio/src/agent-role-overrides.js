const ROLE_ALIASES = Object.freeze({
  architect: ['architect','architecture','planner','planning','mimar','mimari','planlayici','planlayıcı'],
  builder: ['builder','developer','coder','implementer','code','uygulayici','uygulayıcı','kodlayici','kodlayıcı','geliştirici'],
  reviewer: ['reviewer','review','inceleyici','inceleme'],
  tester: ['tester','test','qa','testci','testçi','test uzmanı'],
  security: ['security','sec','güvenlik','guvenlik'],
  researcher: ['researcher','research','araştırmacı','arastirmaci','araştırma','arastirma'],
  optimizer: ['optimizer','performance','performans','optimizasyon'],
  documenter: ['documenter','docs','documentation','dokümantasyon','dokumantasyon','belge'],
  integrator: ['integrator','integration','entegrasyon','bağlantı','baglanti'],
  ux: ['ux','ui','tasarım','tasarim','arayüz','arayuz'],
  reliability: ['reliability','dayanıklılık','dayaniklilik','reliability engineer'],
  auditor: ['auditor','audit','son denetçi','son denetci']
});
const normalize = value => String(value ?? '').trim().toLocaleLowerCase('tr-TR').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');
const aliases = new Map(Object.entries(ROLE_ALIASES).flatMap(([id, values]) => [[id,id],...values.map(value=>[normalize(value),id])]));
export function normalizeAgentRoleOverrides(values,{maxRoles=10}={}) {
  const list=(Array.isArray(values)?values:String(values??'').split(',')).flatMap(value=>String(value??'').split(',')).map(value=>value.trim()).filter(Boolean);
  const roles=[],invalidValues=[];
  for(const value of list){const id=aliases.get(normalize(value));if(!id){invalidValues.push(value.slice(0,80));continue;}if(!roles.includes(id)&&roles.length<Math.max(1,Math.min(12,Number(maxRoles)||10)))roles.push(id);}
  return {roles,invalidValues};
}
export function mergeAgentRoleOverrides({suggestedRoles=[],pinnedRoles=[],excludedRoles=[],requiredRoles=[],maxRoles=5}={}) {
  const pins=normalizeAgentRoleOverrides(pinnedRoles,{maxRoles:12});
  const excludes=normalizeAgentRoleOverrides(excludedRoles,{maxRoles:12});
  const required=normalizeAgentRoleOverrides(requiredRoles,{maxRoles:12}).roles;
  const automatic=normalizeAgentRoleOverrides(suggestedRoles,{maxRoles:12}).roles;
  const requiredSet=new Set(required),excluded=excludes.roles.filter(role=>!requiredSet.has(role));
  const roles=[...new Set([...required,...pins.roles,...automatic.filter(role=>!excluded.includes(role))])].slice(0,Math.max(2,Math.min(10,Number(maxRoles)||3)));
  return {suggestedRoles:roles,pinnedRoles:[...new Set([...required,...pins.roles])].slice(0,12),excludedRoles:excluded,invalidValues:[...pins.invalidValues,...excludes.invalidValues],ignoredRequiredExclusions:excludes.roles.filter(role=>requiredSet.has(role))};
}
