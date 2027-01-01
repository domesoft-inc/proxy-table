//! The form in which cards are handed to the window and kept on disk. `packages/client/src/data/cardPack.ts`
//! reads it, straight into the index's own cards.
//!
//! Every different text is written once and referred to by its place in the list: a stock card list
//! names the same sets, numbers and rarities a hundred thousand times. Numbers are LEB128 varints.
//!
//! ```text
//! "PTCL"  version  texts  bytes  cards      (four letters, then four u32, little endian)
//! the length in bytes of each text          (varints)
//! the texts, one after another              (UTF-8, `bytes` long)
//! the cards                                 (see `Packer::add`)
//! ```

use std::collections::HashMap;

use super::parse::Card;

/// Raise when the layout changes, together with `PACK_VERSION` in cardPack.ts.
pub const PACK_VERSION: u32 = 1;

const BACK: u8 = 1;
const TOKEN: u8 = 2;
const PT: u8 = 4;
const LOYALTY: u8 = 8;
const MADE_BY: u8 = 16;
/// The mana value is eight bytes of floating point, not a varint.
const ODD_CMC: u8 = 32;

fn varint(out: &mut Vec<u8>, mut value: u32) {
  while value >= 0x80 {
    out.push(value as u8 | 0x80);
    value >>= 7;
  }
  out.push(value as u8);
}

#[derive(Default)]
pub struct Packer {
  known: HashMap<String, u32>,
  lengths: Vec<u8>,
  texts: Vec<u8>,
  records: Vec<u8>,
  cards: u32,
}

impl Packer {
  /// The place of a text in the list, where it is put when it is new.
  fn place(&mut self, text: String) -> u32 {
    let next = self.known.len() as u32;
    let (lengths, texts) = (&mut self.lengths, &mut self.texts);
    *self.known.entry(text).or_insert_with_key(|text| {
      varint(lengths, text.len() as u32);
      texts.extend_from_slice(text.as_bytes());
      next
    })
  }

  fn text(&mut self, text: String) {
    let place = self.place(text);
    varint(&mut self.records, place);
  }

  /// 0 for none, else one more than the text's place.
  fn maybe(&mut self, text: Option<String>) {
    let place = text.map_or(0, |text| self.place(text) + 1);
    varint(&mut self.records, place);
  }

  pub fn add(&mut self, card: Card) {
    let whole = card.cmc >= 0.0 && card.cmc.fract() == 0.0 && card.cmc <= f64::from(i32::MAX) && !card.cmc.is_sign_negative();
    let flag = |on: bool, bit: u8| if on { bit } else { 0 };
    self.records.push(
      flag(card.back, BACK)
        | flag(card.is_token, TOKEN)
        | flag(card.pt.is_some(), PT)
        | flag(card.loyalty.is_some(), LOYALTY)
        | flag(!card.made_by.is_empty(), MADE_BY)
        | flag(!whole, ODD_CMC),
    );
    for text in [card.name, card.text, card.type_line, card.main_type, card.mana_cost] {
      self.text(text);
    }
    if whole {
      varint(&mut self.records, card.cmc as u32);
    } else {
      self.records.extend_from_slice(&card.cmc.to_le_bytes());
    }
    for text in [card.colors, card.color_identity, card.layout] {
      self.text(text);
    }
    varint(&mut self.records, card.related.len() as u32);
    for related in card.related {
      self.text(related.name);
      self.maybe(related.attach);
    }
    if !card.made_by.is_empty() {
      varint(&mut self.records, card.made_by.len() as u32);
      for name in card.made_by {
        self.text(name);
      }
    }
    varint(&mut self.records, card.printings.len() as u32);
    for printing in card.printings {
      self.text(printing.set);
      self.text(printing.num);
      self.maybe(printing.rarity);
    }
    for text in [card.pt, card.loyalty].into_iter().flatten() {
      self.text(text);
    }
    self.cards += 1;
  }

  pub fn finish(self) -> Vec<u8> {
    let mut out = Vec::with_capacity(20 + self.lengths.len() + self.texts.len() + self.records.len());
    out.extend_from_slice(b"PTCL");
    for number in [PACK_VERSION, self.known.len() as u32, self.texts.len() as u32, self.cards] {
      out.extend_from_slice(&number.to_le_bytes());
    }
    out.extend_from_slice(&self.lengths);
    out.extend_from_slice(&self.texts);
    out.extend_from_slice(&self.records);
    out
  }
}
