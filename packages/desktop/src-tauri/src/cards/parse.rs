//! Reads a Cockatrice card database (v4 XML) into cards, exactly as `parseCardDatabase` in
//! packages/shared/src/cockatriceXml.ts does.
//!
//! That parser is the reference, and it bears with almost anything, each kind of broken file in its
//! own way. This one reads well-formed files only and *declines* everything it is not sure to read the
//! same way (`Declined`): the window then reads that file itself, as it does outside the app. So a
//! file is either read identically or not at all. The files in packages/shared/fixtures/card-lists
//! hold both sides to that.

use std::borrow::Cow;

/// Raise together with `CACHE_VERSION` in packages/client/src/data/cardIndex.ts, when what is read out
/// of the same file changes: everything saved is then read again once.
pub const PARSER_VERSION: u32 = 1;

/// Why a file is left to the window.
#[derive(Debug, PartialEq, Eq)]
pub struct Declined(pub &'static str);

#[derive(Debug, Default, PartialEq)]
pub struct Printing {
  pub set: String,
  pub num: String,
  pub rarity: Option<String>,
}

#[derive(Debug, Default, PartialEq)]
pub struct Related {
  pub name: String,
  pub attach: Option<String>,
}

/// `Card` in packages/shared/src/types.ts.
#[derive(Debug, Default, PartialEq)]
pub struct Card {
  pub name: String,
  pub text: String,
  pub type_line: String,
  pub main_type: String,
  pub mana_cost: String,
  pub cmc: f64,
  /// The letters one after another: "WU" for `['W', 'U']`.
  pub colors: String,
  pub color_identity: String,
  pub pt: Option<String>,
  pub loyalty: Option<String>,
  pub layout: String,
  pub back: bool,
  pub is_token: bool,
  pub related: Vec<Related>,
  pub made_by: Vec<String>,
  pub printings: Vec<Printing>,
}

/// Deeper than any card file goes; the reference gives up at a hundred.
const MAX_DEPTH: usize = 50;

const ROOT: &str = "cockatrice_carddatabase";

/// White space as JavaScript's `trim` and `\s` know it, which is not quite Rust's.
fn is_js_space(c: char) -> bool {
  matches!(c, '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

fn trim(text: &str) -> &str {
  text.trim_matches(is_js_space)
}

fn blank(text: &str) -> bool {
  trim(text).is_empty()
}

/// JavaScript's `Number(text)` of trimmed text, with 0 for what is no finite number.
fn number(text: &str) -> Result<f64, Declined> {
  let digits = text.strip_prefix(['+', '-']).unwrap_or(text);
  let bytes = digits.as_bytes();
  if bytes.len() > 1 && bytes[0] == b'0' && matches!(bytes[1] | 32, b'x' | b'o' | b'b') {
    return Err(Declined("a number that is not decimal"));
  }
  // What is left of JavaScript's numbers is also Rust's, once "inf" and "nan" are out of the way.
  if !bytes.iter().all(|b| matches!(b, b'0'..=b'9' | b'.' | b'e' | b'E' | b'+' | b'-')) {
    return Ok(0.0);
  }
  Ok(text.parse::<f64>().ok().filter(|n| n.is_finite()).unwrap_or(0.0))
}

fn letters(text: &str) -> String {
  text.chars().filter(char::is_ascii_alphabetic).collect()
}

/// Appends `raw` to `out` with the five entities of XML replaced. Every other reference stays as it is
/// written, numeric ones (`&#8217;`) too: the reference leaves them alone.
fn decode(raw: &str, out: &mut String) -> Result<(), Declined> {
  let mut rest = raw;
  while let Some(at) = rest.find('&') {
    out.push_str(&rest[..at]);
    rest = &rest[at..];
    let known = [("&amp;", "&"), ("&quot;", "\""), ("&apos;", "'"), ("&lt;", "<"), ("&gt;", ">")];
    if let Some((entity, value)) = known.iter().find(|(entity, _)| rest.starts_with(entity)) {
      out.push_str(value);
      rest = &rest[entity.len()..];
      continue;
    }
    if let Some(reference) = rest.strip_prefix("&#") {
      check_numeric(reference)?;
    }
    out.push('&');
    rest = &rest[1..];
  }
  out.push_str(rest);
  Ok(())
}

/// A numeric reference stays as written, unless it stands for a character XML forbids: the reference
/// takes those out, and this reader leaves them to it.
fn check_numeric(rest: &str) -> Result<(), Declined> {
  let odd = Err(Declined("an odd numeric reference"));
  // The reference looks no further than this for the end of one.
  let Some(end) = rest.bytes().take(100).position(|b| b == b';') else { return Ok(()) };
  let body = &rest[..end];
  let (digits, radix) = match body.strip_prefix(['x', 'X']) {
    Some(hex) => (hex, 16),
    None => (body, 10),
  };
  if digits.is_empty() || !digits.chars().all(|c| c.is_digit(radix)) {
    return odd;
  }
  match u32::from_str_radix(digits, radix) {
    Ok(0..=8 | 11 | 12 | 14..=0x1f | 0xd800..=0xdfff) => odd,
    // Too large to be a character at all: left alone like the ordinary ones.
    _ => Ok(()),
  }
}

/// An element that is expected once. Written twice it becomes a list to the reference, whose text is empty.
#[derive(Default)]
struct Once {
  seen: u32,
  text: String,
}

impl Once {
  fn put(&mut self, text: String) {
    self.seen += 1;
    self.text = text;
  }
  fn raw(self) -> String {
    if self.seen == 1 { self.text } else { String::new() }
  }
  fn trimmed(self) -> String {
    trim(&self.raw()).to_owned()
  }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Prop {
  Type,
  MainType,
  ManaCost,
  Cmc,
  Colors,
  ColorIdentity,
  Layout,
  Side,
  Pt,
  Loyalty,
}
const PROPS: usize = Prop::Loyalty as usize + 1;

/// Where in the document an element is, as far as it matters.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Place {
  Root,
  Cards,
  Card,
  Name,
  Text,
  Token,
  Related,
  MadeBy,
  Set,
  Prop,
  PropField(Prop),
  /// Not read. Its children are not either.
  Other,
}

impl Place {
  /// Whether the element's own text is wanted.
  fn has_text(self) -> bool {
    !matches!(self, Place::Root | Place::Cards | Place::Card | Place::Prop | Place::Other)
  }
}

/// The attributes that are read, of `<set>` and `<related>`.
#[derive(Default)]
struct Attributes {
  num: Option<String>,
  rarity: Option<String>,
  attach: Option<String>,
}

struct Open<'a> {
  name: &'a str,
  place: Place,
  attributes: Attributes,
  text: String,
}

/// The card being read, as its elements come by.
#[derive(Default)]
struct Raw {
  name: Once,
  text: Once,
  token: Once,
  props_seen: u32,
  props: [Once; PROPS],
  related: Vec<Related>,
  made_by: Vec<String>,
  printings: Vec<Printing>,
}

/// An attribute's value as the reference uses it: trimmed, and absent when blank.
fn attribute(value: Option<String>) -> Option<String> {
  value.map(|v| trim(&v).to_owned()).filter(|v| !v.is_empty())
}

impl Raw {
  fn close(&mut self, element: Open) {
    let Open { place, attributes, text, .. } = element;
    match place {
      Place::Name => self.name.put(text),
      Place::Text => self.text.put(text),
      Place::Token => self.token.put(text),
      Place::Prop => self.props_seen += 1,
      Place::PropField(prop) => self.props[prop as usize].put(text),
      Place::Related if !blank(&text) => self.related.push(Related { name: text, attach: attribute(attributes.attach) }),
      Place::MadeBy if !blank(&text) => self.made_by.push(text),
      Place::Set if !blank(&text) => self.printings.push(Printing {
        set: trim(&text).to_owned(),
        num: attribute(attributes.num).unwrap_or_default(),
        rarity: attribute(attributes.rarity),
      }),
      _ => {}
    }
  }

  /// The finished card; none when it has no name.
  fn finish(self) -> Result<Option<Card>, Declined> {
    let name = self.name.raw();
    if blank(&name) {
      return Ok(None);
    }
    let mut props = if self.props_seen == 1 { self.props } else { Default::default() };
    let mut prop = |which: Prop| std::mem::take(&mut props[which as usize]).trimmed();
    let some = |text: String| Some(text).filter(|t| !t.is_empty());
    Ok(Some(Card {
      name,
      text: self.text.trimmed(),
      type_line: prop(Prop::Type),
      main_type: prop(Prop::MainType),
      mana_cost: prop(Prop::ManaCost),
      cmc: number(&prop(Prop::Cmc))?,
      colors: letters(&prop(Prop::Colors)),
      color_identity: letters(&prop(Prop::ColorIdentity)),
      layout: some(prop(Prop::Layout)).unwrap_or_else(|| "normal".to_owned()),
      back: prop(Prop::Side) == "back",
      is_token: self.token.trimmed() == "1",
      related: self.related,
      made_by: self.made_by,
      printings: self.printings,
      pt: some(prop(Prop::Pt)),
      loyalty: some(prop(Prop::Loyalty)),
    }))
  }
}

fn place_of(parent: Place, name: &str) -> Place {
  match (parent, name) {
    (Place::Root, "cards") => Place::Cards,
    (Place::Cards, "card") => Place::Card,
    (Place::Card, "name") => Place::Name,
    (Place::Card, "text") => Place::Text,
    (Place::Card, "token") => Place::Token,
    (Place::Card, "related") => Place::Related,
    (Place::Card, "reverse-related") => Place::MadeBy,
    (Place::Card, "set") => Place::Set,
    (Place::Card, "prop") => Place::Prop,
    (Place::Prop, "type") => Place::PropField(Prop::Type),
    (Place::Prop, "maintype") => Place::PropField(Prop::MainType),
    (Place::Prop, "manacost") => Place::PropField(Prop::ManaCost),
    (Place::Prop, "cmc") => Place::PropField(Prop::Cmc),
    (Place::Prop, "colors") => Place::PropField(Prop::Colors),
    (Place::Prop, "coloridentity") => Place::PropField(Prop::ColorIdentity),
    (Place::Prop, "layout") => Place::PropField(Prop::Layout),
    (Place::Prop, "side") => Place::PropField(Prop::Side),
    (Place::Prop, "pt") => Place::PropField(Prop::Pt),
    (Place::Prop, "loyalty") => Place::PropField(Prop::Loyalty),
    _ => Place::Other,
  }
}

/// Walks along the text of a tag.
struct Cursor<'a> {
  xml: &'a str,
  at: usize,
}

impl<'a> Cursor<'a> {
  fn peek(&self) -> Option<u8> {
    self.xml.as_bytes().get(self.at).copied()
  }

  fn eat(&mut self, byte: u8) -> bool {
    let found = self.peek() == Some(byte);
    self.at += usize::from(found);
    found
  }

  /// Skips white space and says whether there was any.
  fn space(&mut self) -> bool {
    let start = self.at;
    while matches!(self.peek(), Some(b' ' | b'\t' | b'\n')) {
      self.at += 1;
    }
    self.at > start
  }

  fn name(&mut self) -> Result<&'a str, Declined> {
    let start = self.at;
    while matches!(self.peek(), Some(b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'_' | b'-' | b'.' | b':')) {
      self.at += 1;
    }
    let name = &self.xml[start..self.at];
    if !name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_') {
      return Err(Declined("an odd name in a tag"));
    }
    Ok(name)
  }

  /// `name="value"` or `name='value'`; the value as written.
  fn attribute(&mut self) -> Result<(&'a str, &'a str), Declined> {
    let name = self.name()?;
    self.space();
    if !self.eat(b'=') {
      return Err(Declined("an attribute without a value"));
    }
    self.space();
    let quote = match self.peek() {
      Some(quote @ (b'"' | b'\'')) => quote as char,
      _ => return Err(Declined("an attribute without quotes")),
    };
    let start = self.at + 1;
    let length = self.xml[start..].find(quote).ok_or(Declined("a quote that does not end"))?;
    let value = &self.xml[start..start + length];
    if value.bytes().any(|b| b == b'<' || b == b'>') {
      return Err(Declined("a bracket in an attribute"));
    }
    self.at = start + length + 1;
    Ok((name, value))
  }
}

/// The byte after the next `end` from `from` on.
fn after(xml: &str, from: usize, end: &str) -> Result<usize, Declined> {
  xml
    .get(from..)
    .and_then(|rest| rest.find(end))
    .map(|at| from + at + end.len())
    .ok_or(Declined("something that does not end"))
}

/// Calls `each` with every card of the file, in file order. Cards without a name are left out.
/// After an `Err` the cards already handed out are worth nothing.
pub fn parse(bytes: &[u8], mut each: impl FnMut(Card)) -> Result<(), Declined> {
  let xml = std::str::from_utf8(bytes).map_err(|_| Declined("not UTF-8"))?;
  let xml = xml.strip_prefix('\u{feff}').unwrap_or(xml);
  let xml: Cow<str> = if xml.contains('\r') { Cow::Owned(xml.replace("\r\n", "\n").replace('\r', "\n")) } else { Cow::Borrowed(xml) };
  let xml: &str = &xml;

  let mut open: Vec<Open> = Vec::new();
  let mut card = Raw::default();
  let mut seen_root = false;
  let mut seen_cards = false;
  // Text since the last tag. A comment does not end it, so it is put together before it is decoded.
  let mut pending = String::new();
  let mut at = 0;

  while at < xml.len() {
    let next = xml[at..].find('<').map_or(xml.len(), |n| at + n);
    if next > at {
      match open.last() {
        Some(element) if element.place.has_text() => pending.push_str(&xml[at..next]),
        Some(_) => {}
        None if blank(&xml[at..next]) => {}
        None => return Err(Declined("text outside the document")),
      }
      at = next;
      continue;
    }
    let rest = &xml[at..];

    if rest.starts_with("<!--") {
      let end = after(xml, at + 4, "-->")?;
      // The window's reader looks for the first "<cards" in the text, wherever it is.
      if !seen_cards && xml[at..end].contains("<cards") {
        return Err(Declined("a card list in a comment"));
      }
      at = end;
      continue;
    }

    if rest.starts_with("<![CDATA[") {
      let end = after(xml, at, "]]>")?;
      let data = &xml[at + 9..end - 3];
      if open.is_empty() || !seen_cards || data.contains("</card>") || data.contains("<!--") {
        return Err(Declined("odd CDATA"));
      }
      if let Some(element) = open.last_mut().filter(|e| e.place.has_text()) {
        decode(&pending, &mut element.text)?;
        element.text.push_str(data);
      }
      pending.clear();
      at = end;
      continue;
    }

    if rest.starts_with("<?") {
      if seen_root || !rest.starts_with("<?xml") {
        return Err(Declined("a processing instruction"));
      }
      let mut tag = Cursor { xml, at: at + 5 };
      while tag.space() && tag.peek() != Some(b'?') {
        tag.attribute()?;
      }
      if !(tag.eat(b'?') && tag.eat(b'>')) {
        return Err(Declined("an odd declaration"));
      }
      at = tag.at;
      continue;
    }

    if rest.starts_with("</") {
      let mut tag = Cursor { xml, at: at + 2 };
      let name = tag.name()?;
      let spaced = tag.space();
      let mut element = open.pop().filter(|e| e.name == name && !(spaced && name == "card")).ok_or(Declined("a closing tag out of place"))?;
      if !tag.eat(b'>') {
        return Err(Declined("an odd closing tag"));
      }
      if element.place.has_text() {
        decode(&pending, &mut element.text)?;
        pending.clear();
      }
      if element.place == Place::Card {
        if let Some(done) = std::mem::take(&mut card).finish()? {
          each(done);
        }
      } else {
        card.close(element);
      }
      at = tag.at;
      continue;
    }

    let mut tag = Cursor { xml, at: at + 1 };
    let name = tag.name()?;
    let place = match open.last() {
      Some(parent) => place_of(parent.place, name),
      None if name == ROOT && !seen_root => Place::Root,
      None => return Err(Declined("not a card database")),
    };
    match name {
      "cards" if place != Place::Cards || seen_cards => return Err(Declined("a second card list")),
      "card" if place != Place::Card => return Err(Declined("a card out of place")),
      "constructor" | "prototype" | "__proto__" => return Err(Declined("a name the reference refuses")),
      _ => {}
    }
    seen_root = true;
    seen_cards |= place == Place::Cards;
    if open.len() >= MAX_DEPTH {
      return Err(Declined("nested too deep"));
    }
    if let Some(parent) = open.last_mut().filter(|e| e.place.has_text()) {
      decode(&pending, &mut parent.text)?;
      pending.clear();
    }

    let mut attributes = Attributes::default();
    while tag.space() && !matches!(tag.peek(), Some(b'/' | b'>')) {
      let (key, value) = tag.attribute()?;
      let slot = match key {
        "num" => &mut attributes.num,
        "rarity" => &mut attributes.rarity,
        "attach" => &mut attributes.attach,
        _ => continue,
      };
      if matches!(place, Place::Set | Place::Related) {
        let mut decoded = String::new();
        decode(value, &mut decoded)?;
        *slot = Some(decoded);
      }
    }
    let empty = tag.eat(b'/');
    if !tag.eat(b'>') {
      return Err(Declined("an odd tag"));
    }
    at = tag.at;
    let element = Open { name, place, attributes, text: String::new() };
    if !empty {
      open.push(element);
    } else if place != Place::Card {
      card.close(element);
    }
  }

  if !open.is_empty() || !seen_root {
    return Err(Declined("cut off"));
  }
  Ok(())
}
