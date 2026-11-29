import test from 'node:test';
import assert from 'node:assert/strict';
import {createAllowedAiStudioOrigins,isAllowedAiStudioOrigin,applyAiStudioCors} from '../src/ai-studio-origin.mjs';
test('allows local development and Capacitor origins only',()=>{
 const allowed=createAllowedAiStudioOrigins('');
 assert.equal(isAllowedAiStudioOrigin('http://localhost:5173',allowed),true);
 assert.equal(isAllowedAiStudioOrigin('capacitor://localhost',allowed),true);
 assert.equal(isAllowedAiStudioOrigin('https://evil.example',allowed),false);
});
test('accepts explicitly configured HTTPS origins and rejects wildcard or insecure public origins',()=>{
 const allowed=createAllowedAiStudioOrigins('https://studio.example.com');
 assert.equal(isAllowedAiStudioOrigin('https://studio.example.com',allowed),true);
 assert.equal(isAllowedAiStudioOrigin('https://other.example.com',allowed),false);
 assert.equal(isAllowedAiStudioOrigin('http://studio.example.com',allowed),false);
 assert.equal(isAllowedAiStudioOrigin('*',allowed),false);
});
test('sets exact-origin CORS and Private Network Access headers',()=>{
 const allowed=createAllowedAiStudioOrigins('https://studio.example.com'),headers={};
 const response={setHeader:(k,v)=>{headers[k]=v;}};
 assert.equal(applyAiStudioCors({headers:{origin:'https://studio.example.com'}},response,allowed),true);
 assert.equal(headers['Access-Control-Allow-Origin'],'https://studio.example.com');
 assert.equal(headers['Access-Control-Allow-Private-Network'],'true');
 assert.equal(applyAiStudioCors({headers:{origin:'https://evil.example'}},response,allowed),false);
});
