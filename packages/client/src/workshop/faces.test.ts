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

it('unlinks a link that has a comment inside the name, and leaves commented-out ones', () => {
  const old = '<!-- <related attach="transform">Ox</related> -->';
  const xml = setFile(card('Day', { extra: `${old}\r\n      <related attach="transform">Ni<!-- note -->ght</related>` }), card('Night'), card('Ox'));
  expect(otherFaces(xml, 0)).toEqual(['Night']);
  const after = unlinkFaces(xml, 0, 'Test');
  expect(otherFaces(after, 0)).toEqual([]);
  expect(after).toContain(old);
});

it('keeps what lies between two links when unlinking a hand-made one', () => {
  const odd = '<related attach="transform"><!-- a --><![CDATA[x]]></related>';
  const later = '<!-- b --></related>';
  const xml = setFile(card('Day', { extra: `<related attach="transform">Night</related>\r\n      ${odd}\r\n      <text>Keep me</text>\r\n      ${later}` }), card('Night'));
  expect(unlinkFaces(xml, 0, 'Test')).toContain('<text>Keep me</text>');
});
