import { registerBones } from 'boneyard-js/react';
import bones0 from './application-builder.bones.json';
import bones1 from './applications-list.bones.json';
import bones2 from './citizen-dashboard.bones.json';
import bones3 from './document-vault.bones.json';
import bones4 from './kendra-desk.bones.json';
import bones5 from './officer-audit.bones.json';
import bones6 from './officer-dashboard.bones.json';
import bones7 from './officer-queue.bones.json';
import bones8 from './officer-workspace.bones.json';
import bones9 from './profile-setup.bones.json';
import bones10 from './public-verify.bones.json';
import bones11 from './services-explorer.bones.json';

type RegisteredBones = Parameters<typeof registerBones>[0][string];

registerBones({
  'application-builder': bones0 as unknown as RegisteredBones,
  'applications-list': bones1 as unknown as RegisteredBones,
  'citizen-dashboard': bones2 as unknown as RegisteredBones,
  'document-vault': bones3 as unknown as RegisteredBones,
  'kendra-desk': bones4 as unknown as RegisteredBones,
  'officer-audit': bones5 as unknown as RegisteredBones,
  'officer-dashboard': bones6 as unknown as RegisteredBones,
  'officer-queue': bones7 as unknown as RegisteredBones,
  'officer-workspace': bones8 as unknown as RegisteredBones,
  'profile-setup': bones9 as unknown as RegisteredBones,
  'public-verify': bones10 as unknown as RegisteredBones,
  'services-explorer': bones11 as unknown as RegisteredBones,
});
