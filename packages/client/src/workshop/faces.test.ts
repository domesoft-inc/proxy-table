import { describe, expect, it } from 'vitest';
import { linkFaces, otherFaces, unlinkFaces } from './faces.js';
import { card, setFile } from './testKit.js';

const file = setFile(card('Day'), card('Night'), card('Ox'));

describe('the two faces of a card', () => {
  it('links two cards as front and back, both ways', () => {
    const xml = linkFaces(file, 0, 1, 'Test');
    expect(xml).toContain('<related attach="transform">Night</related>');
    expect(xml).toContain('<related attach="transform">Day</related>');
    expect(xml.match(/<layout>transform<\/layout>/g)).toHaveLength(2);
    expect(xml.match(/<side>back<\/side>/g)).toHaveLength(1);
    expect(otherFaces(xml, 0)).toEqual(['Night']);
    expect(otherFaces(xml, 1)).toEqual(['Day']);
    expect(otherFaces(xml, 2)).toEqual([]);
  });

  it('unlinking puts the file back as it was', () => {
    expect(unlinkFaces(linkFaces(file, 0, 1, 'Test'), 1, 'Test')).toBe(file);
  });
});
