'use strict';
const failureKinds=['authentication','permission','network','missing-input','tool-unavailable','unknown'];
const defaultFields=['タイトル','AI要約'];
function displayFields(format){
 return [...new Set([...defaultFields,...format.split(/[\n,、]/).map(label=>label.trim()).filter(Boolean)])];
}
function fieldsOf(format){
 const fields=displayFields(format);
 if(fields.length>12||fields.some(label=>label.length>60))throw new Error('表示項目は各60文字以内、合計12個まで指定できます。');
 return fields;
}
function responseSchema(fields){
 const properties=Object.fromEntries(fields.map((label,i)=>['field'+i,{type:'string',description:label}]));
 properties.sourceUrl={type:['string','null'],description:'取得元で確認した個別ページの絶対URL。不明ならnull。'};
 return {type:'object',additionalProperties:false,required:['status','items','failureKind'],properties:{
  failureKind:{type:['string','null'],enum:[null,...failureKinds]},
  status:{type:'string',enum:['ok','unavailable']},items:{type:'array',items:{type:'object',additionalProperties:false,properties,required:Object.keys(properties)}}
 }};
}
module.exports={failureKinds,defaultFields,displayFields,fieldsOf,responseSchema};
