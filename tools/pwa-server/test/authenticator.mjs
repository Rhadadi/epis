/* Test-only WebAuthn protocol fixture. Production verification uses SimpleWebAuthn. */
import {generateKeyPairSync,randomBytes,createHash,sign} from 'node:crypto';
import {isoCBOR} from '@simplewebauthn/server/helpers';

const bytes = value => Buffer.from(value,'base64url');
const sha = value => createHash('sha256').update(value).digest();
export function authenticator(rpID,origin) {
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const jwk=publicKey.export({format:'jwk'}), id=randomBytes(32);
  let userHandle, counter=0;
  function data(type,challenge) {return Buffer.from(JSON.stringify({type,challenge,origin,crossOrigin:false}));}
  return {
    register(options) {
      userHandle=options.user.id;
      const cose=isoCBOR.encode(new Map([[1,2],[3,-7],[-1,1],[-2,bytes(jwk.x)],[-3,bytes(jwk.y)]]));
      const size=Buffer.alloc(2);size.writeUInt16BE(id.length);
      const authData=Buffer.concat([sha(rpID),Buffer.from([0x45]),Buffer.alloc(4),Buffer.alloc(16),size,id,Buffer.from(cose)]);
      const attestation=isoCBOR.encode(new Map([['fmt','none'],['attStmt',new Map()],['authData',new Uint8Array(authData)]]));
      return {id:id.toString('base64url'),rawId:id.toString('base64url'),type:'public-key',authenticatorAttachment:'platform',clientExtensionResults:{credProps:{rk:true}},
        response:{clientDataJSON:data('webauthn.create',options.challenge).toString('base64url'),attestationObject:Buffer.from(attestation).toString('base64url'),transports:['internal']}};
    },
    authenticate(options) {
      const count=Buffer.alloc(4);count.writeUInt32BE(++counter);
      const authData=Buffer.concat([sha(rpID),Buffer.from([0x05]),count]);
      const client=data('webauthn.get',options.challenge);
      const signature=sign('sha256',Buffer.concat([authData,sha(client)]),privateKey);
      return {id:id.toString('base64url'),rawId:id.toString('base64url'),type:'public-key',authenticatorAttachment:'platform',clientExtensionResults:{},
        response:{clientDataJSON:client.toString('base64url'),authenticatorData:authData.toString('base64url'),signature:signature.toString('base64url'),userHandle}};
    }
  };
}
