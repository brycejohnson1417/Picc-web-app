import { describe, expect, it } from 'vitest';
import { filterTerritoryMicrobusinesses, microbusinessPinBadge } from './microbusiness';

const retail = { name: 'Retail', licenseNumber: 'OCM-RETL-24-000150-D1' };
const micro = { name: 'Micro', licenseNumber: ' ocm-micr-24-000047-d1 ' };
const processor = { name: 'Processor', licenseNumber: 'OCM-AUCP-01-929383' };
const unknown = { name: 'Unknown', licenseNumber: null };

describe('Territory microbusiness presentation', () => {
  it('hides microbusinesses by default without hiding other or unknown license types', () => {
    expect(filterTerritoryMicrobusinesses([retail, micro, processor, unknown])).toEqual([retail, processor, unknown]);
  });

  it('adds microbusinesses to existing results when enabled', () => {
    expect(filterTerritoryMicrobusinesses([retail, micro], true)).toEqual([retail, micro]);
  });

  it('badges only the microbusiness license, not a name or unrelated prefix', () => {
    expect(microbusinessPinBadge(micro)).toBe('M');
    expect(microbusinessPinBadge(retail)).toBeNull();
    expect(microbusinessPinBadge(processor)).toBeNull();
    expect(microbusinessPinBadge({ licenseNumber: 'TEST-OCM-MICR-24' })).toBeNull();
    expect(microbusinessPinBadge(unknown)).toBeNull();
  });
});
