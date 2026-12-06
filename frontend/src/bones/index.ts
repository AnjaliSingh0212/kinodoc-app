import { configureBoneyard } from 'boneyard-js/react';
import './registry';

configureBoneyard({
  color: '#e2e8f0',
  shimmerColor: '#f8fafc',
  animate: 'shimmer',
  speed: '1.6s',
  transition: 250,
  select: 'viewport',
});
