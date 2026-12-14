import { toNfc } from '../lib/normalize';
import type {
  Field,
  FieldDisplay,
  FieldKind,
  FieldRole,
  Template,
  TiptapJSON,
} from '../model/types';

function txt(value: string): TiptapJSON {
  return { type: 'text', text: toNfc(value) };
}

function fld(fieldId: string, display: FieldDisplay = 'value', placeholder = '________'): TiptapJSON {
  return {
    type: 'text',
    text: toNfc(placeholder),
    marks: [{ type: 'field', attrs: { fieldId, display } }],
  };
}

function headingNode(level: number, text: string, align?: 'left' | 'center' | 'right'): TiptapJSON {
  return {
    type: 'heading',
    attrs: align ? { level, textAlign: align } : { level },
    content: [txt(text)],
  };
}

function paraNode(content: TiptapJSON[], align?: 'left' | 'center' | 'right' | 'justify'): TiptapJSON {
  return {
    type: 'paragraph',
    ...(align ? { attrs: { textAlign: align } } : {}),
    content,
  };
}

function clauseNode(id: string, number: number, content: TiptapJSON[]): TiptapJSON {
  return {
    type: 'clause',
    attrs: { id, number },
    content: [paraNode(content)],
  };
}

function kvTable(rows: Array<[string, TiptapJSON[]]>): TiptapJSON {
  return {
    type: 'table',
    content: rows.map(([label, rightContent]) => ({
      type: 'tableRow',
      content: [
        { type: 'tableHeader', content: [paraNode([txt(label)])] },
        { type: 'tableCell', content: [paraNode(rightContent)] },
      ],
    })),
  };
}

function sigNode(parties: string[]): TiptapJSON {
  return {
    type: 'signatureBlock',
    attrs: { parties: parties.map((p) => toNfc(p)) },
  };
}

function makeField(
  id: string,
  role: FieldRole,
  label: string,
  kind: FieldKind,
  value = '',
  confirmed = false
): Field {
  return { id, role, label, kind, value: toNfc(value), confirmed };
}

function buildHindiRentFields(values?: Partial<Record<FieldRole, string>>, confirmed = false): Field[] {
  return [
    makeField('f_owner', 'owner', 'Landlord / Owner Name', 'name', values?.owner ?? '', confirmed),
    makeField('f_tenant', 'tenant', 'Tenant Name', 'name', values?.tenant ?? '', confirmed),
    makeField('f_property', 'property_address', 'Property Address', 'address', values?.property_address ?? '', confirmed),
    makeField('f_rent', 'monthly_rent', 'Monthly Rent', 'amount', values?.monthly_rent ?? '', confirmed),
    makeField('f_deposit', 'security_deposit', 'Security Deposit', 'amount', values?.security_deposit ?? '', confirmed),
    makeField('f_start', 'start_date', 'Start Date', 'date', values?.start_date ?? '', confirmed),
    makeField('f_end', 'end_date', 'End Date', 'date', values?.end_date ?? '', confirmed),
    makeField('f_due_day', 'rent_due_day', 'Rent Due Day', 'duration', values?.rent_due_day ?? '', confirmed),
    makeField('f_notice', 'notice_period', 'Notice Period', 'duration', values?.notice_period ?? '', confirmed),
    makeField('f_increment', 'annual_increment', 'Annual Increment (%)', 'percent', values?.annual_increment ?? '', confirmed),
    makeField('f_date', 'agreement_date', 'Agreement Date', 'date', values?.agreement_date ?? '', confirmed),
  ];
}

function buildHindiRentContent(opts: {
  includeSampleLocationAndParentage: boolean;
}): TiptapJSON {
  const preamble = opts.includeSampleLocationAndParentage
    ? [
        txt('यह किरायानामा आज दिनांक '),
        fld('f_date', 'value', '28/12/2026'),
        txt(' को लखनऊ में निम्नलिखित पक्षों के बीच निष्पादित किया गया:'),
      ]
    : [
        txt('यह किरायानामा आज दिनांक '),
        fld('f_date'),
        txt(' को ________ में निम्नलिखित पक्षों के बीच निष्पादित किया गया:'),
      ];

  const ownerLine = opts.includeSampleLocationAndParentage
    ? [
        txt('प्रथम पक्ष (मकान मालिक): श्री '),
        fld('f_owner', 'value', 'सुरेश गुप्ता'),
        txt(', पुत्र श्री रामप्रसाद गुप्ता, निवासी 17, गोमती नगर, लखनऊ।'),
      ]
    : [
        txt('प्रथम पक्ष (मकान मालिक): श्री/श्रीमती '),
        fld('f_owner'),
        txt(', निवासी ________।'),
      ];

  const tenantLine = [
    txt('द्वितीय पक्ष (किरायेदार): श्री '),
    fld('f_tenant'),
    txt('।'),
  ];

  const propertyLine = [
    txt('प्रथम पक्ष श्री '),
    fld('f_owner'),
    txt(' अपनी संपत्ति '),
    fld('f_property'),
    txt(' (जिसे आगे "संपत्ति" कहा गया है) द्वितीय पक्ष को निम्न शर्तों पर किराये पर दे रहे हैं।'),
  ];

  return {
    type: 'doc',
    content: [
      headingNode(1, 'किरायानामा', 'center'),
      paraNode([txt('(रेंट एग्रीमेंट)')], 'center'),
      paraNode(preamble),
      paraNode(ownerLine),
      paraNode(tenantLine),
      paraNode(propertyLine),
      headingNode(2, 'किराया विवरण'),
      kvTable([
        ['मासिक किराया', [txt('₹'), fld('f_rent'), txt('/-')]],
        ['सुरक्षा राशि', [txt('₹'), fld('f_deposit'), txt('/-')]],
        ['अवधि', [fld('f_start'), txt(' से '), fld('f_end')]],
        ['नोटिस अवधि', [fld('f_notice')]],
      ]),
      headingNode(2, 'शर्तें'),
      clauseNode('c1', 1, [
        txt('किरायेदार प्रत्येक माह की '),
        fld('f_due_day'),
        txt(' तारीख तक मासिक किराया ₹'),
        fld('f_rent'),
        txt('/- ('),
        fld('f_rent', 'words'),
        txt(') मकान मालिक के बैंक खाते में जमा करेगा।'),
      ]),
      clauseNode('c2', 2, [
        txt('किरायेदार श्री '),
        fld('f_tenant'),
        txt(' ने ₹'),
        fld('f_deposit'),
        txt('/- ('),
        fld('f_deposit', 'words'),
        txt(') सुरक्षा राशि जमा की है, जो मकान खाली करते समय बिना ब्याज के वापस की जाएगी।'),
      ]),
      clauseNode('c3', 3, [
        txt('यह किरायानामा '),
        fld('f_start'),
        txt(' से '),
        fld('f_end'),
        txt(' तक, कुल 11 माह के लिए मान्य रहेगा।'),
      ]),
      clauseNode('c4', 4, [
        txt('बिजली एवं पानी का बिल किरायेदार द्वारा मीटर रीडिंग के अनुसार अलग से अदा किया जाएगा।'),
      ]),
      clauseNode('c5', 5, [
        txt('किरायेदार संपत्ति का उपयोग केवल आवासीय प्रयोजन हेतु करेगा।'),
      ]),
      clauseNode('c6', 6, [
        txt('अवधि नवीनीकरण पर किराये में प्रति वर्ष '),
        fld('f_increment'),
        txt('% की वृद्धि की जाएगी।'),
      ]),
      clauseNode('c7', 7, [
        txt('किरायेदार मकान में कोई पालतू जानवर नहीं रखेगा।'),
      ]),
      clauseNode('c8', 8, [
        txt('कोई भी पक्ष '),
        fld('f_notice'),
        txt(' का लिखित नोटिस देकर यह किरायानामा समाप्त कर सकता है।'),
      ]),
      clauseNode('c9', 9, [
        txt('मकान मालिक मकान की एक अतिरिक्त चाबी अपने पास रखेगा और किसी भी समय बिना सूचना के निरीक्षण कर सकेगा।'),
      ]),
      sigNode(['मकान मालिक के हस्ताक्षर', 'किरायेदार के हस्ताक्षर']),
    ],
  };
}

const RENT_HI_TEMPLATE: Template = {
  id: 'tpl-rent-hi',
  name: 'Rent Agreement (Hindi)',
  lang: 'hi',
  type: 'rent',
  builtIn: true,
  content: buildHindiRentContent({ includeSampleLocationAndParentage: false }),
  fields: buildHindiRentFields(undefined, false),
};

const RENT_EN_TEMPLATE: Template = {
  id: 'tpl-rent-en',
  name: 'Rent Agreement (English)',
  lang: 'en',
  type: 'rent',
  builtIn: true,
  fields: [
    makeField('f_owner', 'owner', 'Landlord / Owner Name', 'name'),
    makeField('f_tenant', 'tenant', 'Tenant Name', 'name'),
    makeField('f_property', 'property_address', 'Property Address', 'address'),
    makeField('f_rent', 'monthly_rent', 'Monthly Rent', 'amount'),
    makeField('f_deposit', 'security_deposit', 'Security Deposit', 'amount'),
    makeField('f_start', 'start_date', 'Start Date', 'date'),
    makeField('f_end', 'end_date', 'End Date', 'date'),
    makeField('f_due_day', 'rent_due_day', 'Rent Due Day', 'duration'),
    makeField('f_notice', 'notice_period', 'Notice Period', 'duration'),
    makeField('f_increment', 'annual_increment', 'Annual Increment (%)', 'percent'),
    makeField('f_date', 'agreement_date', 'Agreement Date', 'date'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'RENT AGREEMENT', 'center'),
      paraNode([
        txt('This Rent Agreement is made and executed on '),
        fld('f_date'),
        txt(' between the following parties:'),
      ]),
      paraNode([
        txt('First Party (Landlord / Owner): '),
        fld('f_owner'),
        txt(', residing at ________.'),
      ]),
      paraNode([
        txt('Second Party (Tenant): '),
        fld('f_tenant'),
        txt(', residing at ________.'),
      ]),
      paraNode([
        txt('The Landlord '),
        fld('f_owner'),
        txt(' agrees to let out the residential premises situated at '),
        fld('f_property'),
        txt(' (hereinafter called the "Premises") to the Tenant on the terms below.'),
      ]),
      headingNode(2, 'Rent Summary'),
      kvTable([
        ['Monthly Rent', [txt('Rs. '), fld('f_rent'), txt('/-')]],
        ['Security Deposit', [txt('Rs. '), fld('f_deposit'), txt('/-')]],
        ['Lease Period', [fld('f_start'), txt(' to '), fld('f_end')]],
        ['Notice Period', [fld('f_notice')]],
      ]),
      headingNode(2, 'Terms and Conditions'),
      clauseNode('c1', 1, [
        txt('The Tenant shall pay monthly rent of Rs. '),
        fld('f_rent'),
        txt('/- ('),
        fld('f_rent', 'words'),
        txt(') on or before the '),
        fld('f_due_day'),
        txt(' day of every calendar month.'),
      ]),
      clauseNode('c2', 2, [
        txt('The Tenant '),
        fld('f_tenant'),
        txt(' has paid an interest-free security deposit of Rs. '),
        fld('f_deposit'),
        txt('/- ('),
        fld('f_deposit', 'words'),
        txt('), refundable upon peaceful handover of keys.'),
      ]),
      clauseNode('c3', 3, [
        txt('This tenancy shall remain valid from '),
        fld('f_start'),
        txt(' to '),
        fld('f_end'),
        txt(' unless terminated earlier in writing.'),
      ]),
      clauseNode('c4', 4, [
        txt('Electricity, water, and society maintenance charges shall be paid separately by the Tenant as per actual meter bills.'),
      ]),
      clauseNode('c5', 5, [
        txt('The Tenant shall use the Premises strictly for residential living and shall not sublet any part without prior written consent.'),
      ]),
      clauseNode('c6', 6, [
        txt('Upon mutual renewal after completion of the term, monthly rent shall increase by '),
        fld('f_increment'),
        txt('% per annum.'),
      ]),
      clauseNode('c7', 7, [
        txt('The Tenant shall maintain internal fixtures in good condition and refrain from making structural changes.'),
      ]),
      clauseNode('c8', 8, [
        txt('Either party may terminate this agreement by giving '),
        fld('f_notice'),
        txt(' prior written notice to the other party.'),
      ]),
      clauseNode('c9', 9, [
        txt('The Landlord or an authorized representative may inspect the Premises with reasonable prior intimation during daytime.'),
      ]),
      sigNode(['Landlord Signature', 'Tenant Signature']),
    ],
  },
};

const SALE_HI_TEMPLATE: Template = {
  id: 'tpl-sale-hi',
  name: 'Agreement to Sell (Hindi)',
  lang: 'hi',
  type: 'sale',
  builtIn: true,
  fields: [
    makeField('f_seller', 'seller', 'Seller Name', 'name'),
    makeField('f_buyer', 'buyer', 'Buyer Name', 'name'),
    makeField('f_property', 'property_address', 'Property Address', 'address'),
    makeField('f_price', 'sale_price', 'Total Sale Price', 'amount'),
    makeField('f_advance', 'advance', 'Advance / Bayana', 'amount'),
    makeField('f_date', 'agreement_date', 'Agreement Date', 'date'),
    makeField('f_end', 'end_date', 'Registration Due Date', 'date'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'विक्रय अनुबंध', 'center'),
      paraNode([txt('(एग्रीमेंट टू सेल)')], 'center'),
      paraNode([
        txt('यह विक्रय अनुबंध आज दिनांक '),
        fld('f_date'),
        txt(' को निम्नलिखित दोनों पक्षों की आपसी सहमति से निष्पादित किया गया:'),
      ]),
      paraNode([
        txt('प्रथम पक्ष (विक्रेता): श्री/श्रीमती '),
        fld('f_seller'),
        txt(', निवासी ________।'),
      ]),
      paraNode([
        txt('द्वितीय पक्ष (क्रेता): श्री/श्रीमती '),
        fld('f_buyer'),
        txt(', निवासी ________।'),
      ]),
      paraNode([
        txt('प्रथम पक्ष '),
        fld('f_seller'),
        txt(' अपनी अचल संपत्ति स्थित '),
        fld('f_property'),
        txt(' को द्वितीय पक्ष '),
        fld('f_buyer'),
        txt(' को विक्रय करने हेतु सहमत हुए हैं।'),
      ]),
      headingNode(2, 'विक्रय विवरण'),
      kvTable([
        ['कुल विक्रय मूल्य', [txt('₹'), fld('f_price'), txt('/-')]],
        ['बयाना / अग्रिम राशि', [txt('₹'), fld('f_advance'), txt('/-')]],
        ['रजिस्ट्री अंतिम तिथि', [fld('f_end')]],
      ]),
      headingNode(2, 'अनुबंध की शर्तें'),
      clauseNode('c1', 1, [
        txt('संपत्ति का कुल विक्रय मूल्य ₹'),
        fld('f_price'),
        txt('/- ('),
        fld('f_price', 'words'),
        txt(') तय किया गया है।'),
      ]),
      clauseNode('c2', 2, [
        txt('क्रेता '),
        fld('f_buyer'),
        txt(' ने आज अग्रिम बयाना राशि ₹'),
        fld('f_advance'),
        txt('/- ('),
        fld('f_advance', 'words'),
        txt(') विक्रेता को अदा कर दी है।'),
      ]),
      clauseNode('c3', 3, [
        txt('शेष विक्रय राशि का भुगतान दिनांक '),
        fld('f_end'),
        txt(' तक या उससे पूर्व बैनामा पंजीकरण के समय किया जाएगा।'),
      ]),
      clauseNode('c4', 4, [
        txt('विक्रेता प्रमाणित करते हैं कि संपत्ति पूर्णतः भारमुक्त, विवादरहित तथा अन्य किसी को बंधक या विक्रय नहीं की गई है।'),
      ]),
      clauseNode('c5', 5, [
        txt('रजिस्ट्री तिथि से पूर्व के सभी गृहकर, जलकर तथा विद्युत देय विक्रेता द्वारा चुकता किए जाएंगे।'),
      ]),
      clauseNode('c6', 6, [
        txt('पंजीकरण शुल्क एवं स्टाम्प ड्यूटी का वहन क्रेता द्वारा नियमानुसार किया जाएगा।'),
      ]),
      clauseNode('c7', 7, [
        txt('निर्धारित अवधि में विक्रेता के मुकरने पर क्रेता को बयाना वापस पाने तथा विधिक कार्यवाही का अधिकार होगा।'),
      ]),
      sigNode(['विक्रेता के हस्ताक्षर', 'क्रेता के हस्ताक्षर']),
    ],
  },
};

const LEAVE_LICENCE_EN_TEMPLATE: Template = {
  id: 'tpl-leave-licence-en',
  name: 'Leave & Licence (English)',
  lang: 'en',
  type: 'leave_licence',
  builtIn: true,
  fields: [
    makeField('f_owner', 'owner', 'Licensor Name', 'name'),
    makeField('f_tenant', 'tenant', 'Licensee Name', 'name'),
    makeField('f_property', 'property_address', 'Licensed Premises', 'address'),
    makeField('f_rent', 'monthly_rent', 'Monthly Licence Fee', 'amount'),
    makeField('f_deposit', 'security_deposit', 'Security Deposit', 'amount'),
    makeField('f_start', 'start_date', 'Start Date', 'date'),
    makeField('f_end', 'end_date', 'End Date', 'date'),
    makeField('f_notice', 'notice_period', 'Notice Period', 'duration'),
    makeField('f_date', 'agreement_date', 'Agreement Date', 'date'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'LEAVE AND LICENCE AGREEMENT', 'center'),
      paraNode([
        txt('This Leave and Licence Agreement is executed on '),
        fld('f_date'),
        txt(' between the Licensor and Licensee named below:'),
      ]),
      paraNode([
        txt('Licensor (Owner): '),
        fld('f_owner'),
        txt(', residing at ________.'),
      ]),
      paraNode([
        txt('Licensee (Occupant): '),
        fld('f_tenant'),
        txt(', residing at ________.'),
      ]),
      paraNode([
        txt('The Licensor '),
        fld('f_owner'),
        txt(' hereby grants temporary permission to the Licensee '),
        fld('f_tenant'),
        txt(' to occupy the premises at '),
        fld('f_property'),
        txt(' strictly on a leave and licence basis.'),
      ]),
      headingNode(2, 'Licence Schedule'),
      kvTable([
        ['Monthly Licence Fee', [txt('Rs. '), fld('f_rent'), txt('/-')]],
        ['Refundable Deposit', [txt('Rs. '), fld('f_deposit'), txt('/-')]],
        ['Licence Term', [fld('f_start'), txt(' to '), fld('f_end')]],
        ['Notice Period', [fld('f_notice')]],
      ]),
      headingNode(2, 'Conditions of Licence'),
      clauseNode('c1', 1, [
        txt('The Licensee shall pay a monthly compensation of Rs. '),
        fld('f_rent'),
        txt('/- ('),
        fld('f_rent', 'words'),
        txt(') promptly each month.'),
      ]),
      clauseNode('c2', 2, [
        txt('The Licensee has deposited Rs. '),
        fld('f_deposit'),
        txt('/- ('),
        fld('f_deposit', 'words'),
        txt(') as interest-free refundable security, returned upon vacating the premises.'),
      ]),
      clauseNode('c3', 3, [
        txt('This licence shall remain active from '),
        fld('f_start'),
        txt(' until '),
        fld('f_end'),
        txt(' and creates no tenancy, lease, or permanent occupancy right.'),
      ]),
      clauseNode('c4', 4, [
        txt('Legal possession and control of the licensed premises shall always remain with the Licensor.'),
      ]),
      clauseNode('c5', 5, [
        txt('Electricity, gas, and water bills accrued during the licence term shall be settled by the Licensee.'),
      ]),
      clauseNode('c6', 6, [
        txt('The Licensee shall not assign, transfer, or permit third parties to occupy the premises.'),
      ]),
      clauseNode('c7', 7, [
        txt('Either party may revoke this licence by serving '),
        fld('f_notice'),
        txt(' written notice.'),
      ]),
      clauseNode('c8', 8, [
        txt('Upon expiry or revocation, the Licensee shall immediately vacate and remove all personal belongings.'),
      ]),
      sigNode(['Licensor Signature', 'Licensee Signature']),
    ],
  },
};

const SALE_EN_TEMPLATE: Template = {
  id: 'tpl-sale-en',
  name: 'Agreement to Sell (English)',
  lang: 'en',
  type: 'sale',
  builtIn: true,
  fields: [
    makeField('f_place', 'custom', 'Execution Place', 'text'),
    makeField('f_date', 'agreement_date', 'Agreement Date', 'date'),
    makeField('f_seller', 'seller', 'Seller Name', 'name'),
    makeField('f_seller_parent', 'custom', 'Seller S/o, W/o, D/o', 'name'),
    makeField('f_seller_aadhaar', 'custom', 'Seller Aadhaar No.', 'text'),
    makeField('f_seller_pan', 'custom', 'Seller PAN No.', 'text'),
    makeField('f_seller_addr', 'custom', 'Seller Address', 'address'),
    makeField('f_buyer', 'buyer', 'Buyer Name', 'name'),
    makeField('f_buyer_parent', 'custom', 'Buyer S/o, W/o, D/o', 'name'),
    makeField('f_buyer_aadhaar', 'custom', 'Buyer Aadhaar No.', 'text'),
    makeField('f_buyer_pan', 'custom', 'Buyer PAN No.', 'text'),
    makeField('f_buyer_addr', 'custom', 'Buyer Address', 'address'),
    makeField('f_property', 'property_address', 'Property / Unit Description', 'address'),
    makeField('f_area', 'custom', 'Saleable / Super Area', 'text'),
    makeField('f_builder', 'custom', 'Builder / Developer Name', 'text'),
    makeField('f_allotment_date', 'custom', 'Allotment Letter Date', 'date'),
    makeField('f_price', 'sale_price', 'Total Sale Consideration', 'amount'),
    makeField('f_advance', 'advance', 'Advance / Bayana Amount', 'amount'),
    makeField('f_transfer_days', 'notice_period', 'Transfer Stipulated Period', 'duration'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'AGREEMENT TO SELL', 'center'),
      paraNode([
        txt('This Agreement to Sell is made and executed at '),
        fld('f_place'),
        txt(' on this '),
        fld('f_date', 'date_long'),
        txt(' between '),
        fld('f_seller'),
        txt(' (Aadhaar No. '),
        fld('f_seller_aadhaar'),
        txt(', PAN No. '),
        fld('f_seller_pan'),
        txt('), S/W/D/o '),
        fld('f_seller_parent'),
        txt(', R/o '),
        fld('f_seller_addr'),
        txt(' (hereinafter called the "SELLER").'),
      ]),
      paraNode([txt('AND')], 'center'),
      paraNode([
        fld('f_buyer'),
        txt(' (Aadhaar No. '),
        fld('f_buyer_aadhaar'),
        txt(', PAN No. '),
        fld('f_buyer_pan'),
        txt('), S/W/D/o '),
        fld('f_buyer_parent'),
        txt(', R/o '),
        fld('f_buyer_addr'),
        txt(' (hereinafter called the "BUYER").'),
      ]),
      paraNode([
        txt(
          '(The expressions "SELLER" and "BUYER" shall mean and include their respective legal heirs, successors, nominees, executors, administrators, and legal representatives. The SELLER and the BUYER are hereinafter collectively referred to as the "Parties" and individually as a "Party".)'
        ),
      ]),
      paraNode([
        txt('AND WHEREAS the SELLER is the actual owner/allottee of the property '),
        fld('f_property'),
        txt(' having a saleable area of '),
        fld('f_area'),
        txt(' allotted/sold by '),
        fld('f_builder'),
        txt(' vide Allotment Letter / Deed dated '),
        fld('f_allotment_date'),
        txt(' (hereinafter referred to as the "Property"), and no one else besides the SELLER has any right, title, or interest in the said Property.'),
      ]),
      headingNode(2, 'NOW THIS AGREEMENT TO SELL WITNESSETH AS UNDER:'),
      clauseNode('c1', 1, [
        txt('That the total sale consideration of the Property has been settled at Rs. '),
        fld('f_price'),
        txt('/- (Rupees '),
        fld('f_price', 'words'),
        txt(') mutually between both the Parties.'),
      ]),
      clauseNode('c2', 2, [
        txt('That the SELLER has received a sum of Rs. '),
        fld('f_advance'),
        txt('/- (Rupees '),
        fld('f_advance', 'words'),
        txt(') from the BUYER as advance/earnest money, the receipt whereof the SELLER hereby acknowledges in the manner detailed below:'),
      ]),
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [paraNode([txt('MODE OF PAYMENT')])] },
              { type: 'tableHeader', content: [paraNode([txt('AMOUNT (Rs.)')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('1. ')])] },
              { type: 'tableCell', content: [paraNode([txt('')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('2. ')])] },
              { type: 'tableCell', content: [paraNode([txt('')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('3. ')])] },
              { type: 'tableCell', content: [paraNode([txt('')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('4. ')])] },
              { type: 'tableCell', content: [paraNode([txt('')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('5. ')])] },
              { type: 'tableCell', content: [paraNode([txt('')])] },
            ],
          },
        ],
      },
      clauseNode('c3', 3, [
        txt(
          'It is hereby agreed and clarified that up to the date of execution of this Agreement, any pending dues, maintenance charges, penalties, interest, or other outstanding amounts in respect of the said Property shall be the sole responsibility of the SELLER to clear and settle. Any maintenance charges or other payable amounts arising after the date of execution hereof shall be borne and paid by the BUYER.'
        ),
      ]),
      clauseNode('c4', 4, [
        txt('That the SELLER shall apply for and obtain transfer permission from '),
        fld('f_builder'),
        txt(
          ' in favour of the BUYER or his/her nominee(s) and shall execute the Transfer Deed / Sale Deed within the prescribed time mentioned in the transfer papers.'
        ),
      ]),
      clauseNode('c5', 5, [
        txt(
          'That the SELLER declares and assures the BUYER that he/she is the sole, exclusive, and absolute owner/allottee of the said Property and has full right and absolute authority to transfer and sell the same to the BUYER. After completion of transfer/registration of rights by the '
        ),
        fld('f_builder'),
        txt(', the SELLER shall have no remaining liabilities in respect of the said Property.'),
      ]),
      clauseNode('c6', 6, [
        txt(
          'That the SELLER hereby undertakes to execute and sign all such papers, forms, NOCs, and documents whatsoever required for transfer of ownership of the said Property at the request of the BUYER without hesitation or delay.'
        ),
      ]),
      clauseNode('c7', 7, [
        txt(
          'That the BUYER shall have full right to get the Transfer Deed / Nomination Deed / Sale Deed of the said Property executed in his/her favour or in favour of his/her nominee(s), for which the SELLER has no objection.'
        ),
      ]),
      clauseNode('c8', 8, [
        txt(
          'That the SELLER shall clear all outstanding dues in all forms—whether tax, fees, penalty, levy, duty, lease rent, or demands—in respect of the said Property up to the execution date hereof, and all future dues thereafter shall be paid by the BUYER.'
        ),
      ]),
      clauseNode('c9', 9, [
        txt(
          'That if the SELLER fails or refuses to get the legal documents transferred in favour of the BUYER within the stipulated period of '
        ),
        fld('f_transfer_days'),
        txt(', the SELLER shall be liable to pay back double of the amount paid by the BUYER.'),
      ]),
      clauseNode('c10', 10, [
        txt(
          'That if the BUYER fails, except for genuine reason, to get the documents transferred in his/her or nominee(s) favour within the stipulated period despite readiness of the SELLER, the SELLER shall forfeit the earnest money paid and this Agreement shall stand cancelled automatically.'
        ),
      ]),
      clauseNode('c11', 11, [
        txt(
          'That on the SELLER failing to perform or comply with the stipulations contained herein, the BUYER shall have the right to enforce this transaction after depositing the balance amount, if any, through a court of law by Specific Performance of the contract at the risk, cost, and expenses of the SELLER.'
        ),
      ]),
      clauseNode('c12', 12, [
        txt(
          'This Agreement constitutes the entire Agreement between the Parties and revokes and supersedes all prior understandings or discussions. The terms of this Agreement shall not be modified except by written amendment signed by both Parties.'
        ),
      ]),
      clauseNode('c13', 13, [
        txt(
          'That the SELLER hereby declares and assures the BUYER that the said Property is free from all financial charges, encumbrances, mortgages, trusts, acquisitions, or defects in title, and if ever proved otherwise, the SELLER shall remain liable and responsible for the same.'
        ),
      ]),
      clauseNode('c14', 14, [
        txt(
          'That the SELLER covenants and assures the BUYER that he/she has not entered into any prior agreement for sale regarding the said Property with any third party, will not create any third-party interest, and shall keep the BUYER indemnified against all losses and damages suffered by the BUYER.'
        ),
      ]),
      clauseNode('c15', 15, [
        txt('TRANSFER CHARGES / ADMIN CHARGES SHALL BE PAID BY THE BUYER DIRECTLY TO THE BUILDER / AUTHORITY.'),
      ]),
      sigNode(['SELLER SIGNATURE', 'BUYER SIGNATURE']),
    ],
  },
};

const TRANSFER_NOC_EN_TEMPLATE: Template = {
  id: 'tpl-transfer-noc-en',
  name: 'Transfer NOC Request Letter (English)',
  lang: 'en',
  type: 'other',
  builtIn: true,
  fields: [
    makeField('f_date', 'agreement_date', 'Date', 'date'),
    makeField('f_builder', 'custom', 'Builder / Society Name', 'text'),
    makeField('f_builder_addr', 'custom', 'Builder / Society Address', 'address'),
    makeField('f_unit', 'custom', 'Unit / Flat / Shop No.', 'text'),
    makeField('f_area', 'custom', 'Area (Sq. Ft. / Sq. Mts.)', 'text'),
    makeField('f_project', 'property_address', 'Project Name & Site Address', 'address'),
    makeField('f_seller', 'seller', 'Current Allottee / Seller Name(s)', 'name'),
    makeField('f_seller_addr', 'custom', 'Current Allottee Address', 'address'),
    makeField('f_buyer', 'buyer', 'Transferee / Buyer Name(s)', 'name'),
    makeField('f_buyer_addr', 'custom', 'Transferee Address', 'address'),
    makeField('f_buyer_phone', 'custom', 'Transferee Contact No.', 'text'),
    makeField('f_buyer_email', 'custom', 'Transferee Email ID', 'text'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'APPLICATION FOR TRANSFER NOC', 'center'),
      paraNode([txt('Dated: '), fld('f_date', 'date_long')]),
      paraNode([
        txt('To,\nThe Manager / Authorised Signatory,\n'),
        fld('f_builder'),
        txt('\n'),
        fld('f_builder_addr'),
      ]),
      paraNode([
        txt('Subject: Request for Transfer NOC of Unit No. '),
        fld('f_unit'),
        txt(' in Project '),
        fld('f_project'),
        txt('.'),
      ]),
      paraNode([txt('Dear Sir / Ma’am,')]),
      clauseNode('c1', 1, [
        txt('This has reference to my/our booking/allotment in respect of Unit No. '),
        fld('f_unit'),
        txt(' admeasuring '),
        fld('f_area'),
        txt(' in project '),
        fld('f_project'),
        txt(' (hereinafter referred to as the "Unit").'),
      ]),
      clauseNode('c2', 2, [
        txt('I/We '),
        fld('f_seller'),
        txt(', R/o '),
        fld('f_seller_addr'),
        txt(' wish to transfer the said Property to '),
        fld('f_buyer'),
        txt(', R/o '),
        fld('f_buyer_addr'),
        txt(', Contact No. '),
        fld('f_buyer_phone'),
        txt(' & E-mail '),
        fld('f_buyer_email'),
        txt('.'),
      ]),
      clauseNode('c3', 3, [
        txt('I/We agree to pay the applicable administrative and transfer charges as per Company/Society policy and request you to kindly issue the No Objection Certificate (NOC) for the said transfer at the earliest.'),
      ]),
      paraNode([txt('Thanking you,\nYours faithfully,')]),
      sigNode(['Transferor / Customer Signature', 'Transferee Signature']),
    ],
  },
};

const SELLER_INDEMNITY_EN_TEMPLATE: Template = {
  id: 'tpl-seller-indemnity-en',
  name: 'Seller Declaration / Indemnity Bond (English)',
  lang: 'en',
  type: 'sale',
  builtIn: true,
  fields: [
    makeField('f_place', 'custom', 'Execution Place', 'text'),
    makeField('f_date', 'agreement_date', 'Execution Date', 'date'),
    makeField('f_seller', 'seller', 'Seller / Executant Name', 'name'),
    makeField('f_seller_parent', 'custom', 'Seller S/W/D/o', 'name'),
    makeField('f_seller_addr', 'custom', 'Seller Address', 'address'),
    makeField('f_unit', 'custom', 'Unit No.', 'text'),
    makeField('f_area', 'custom', 'Unit Area (Sq. Mts. / Sq. Ft.)', 'text'),
    makeField('f_project', 'property_address', 'Project Name & Address', 'address'),
    makeField('f_builder', 'custom', 'Builder / Company Name', 'text'),
    makeField('f_deed_date', 'custom', 'Sub-Lease / Conveyance Deed Date', 'date'),
    makeField('f_buyer', 'buyer', 'Purchaser / Buyer Name(s)', 'name'),
    makeField('f_buyer_parent', 'custom', 'Purchaser S/W/D/o', 'name'),
    makeField('f_ats_date', 'custom', 'Agreement to Sell Date', 'date'),
  ],
  content: {
    type: 'doc',
    content: [
      paraNode(
        [txt('[To be executed & notarized on Rs. 100/- Non-Judicial Stamp Paper and signed by each Seller/Allottee]')],
        'center'
      ),
      headingNode(1, 'DECLARATION / INDEMNITY BOND', 'center'),
      paraNode([
        txt('This Declaration / Indemnity Bond is executed at '),
        fld('f_place'),
        txt(' on this '),
        fld('f_date', 'date_long'),
        txt(' by '),
        fld('f_seller'),
        txt(', S/W/D/o '),
        fld('f_seller_parent'),
        txt(', R/o '),
        fld('f_seller_addr'),
        txt(' (hereinafter called the "Executant").'),
      ]),
      clauseNode('c1', 1, [
        txt('That I am the lawful owner/allottee of Unit No. '),
        fld('f_unit'),
        txt(' of size approx. '),
        fld('f_area'),
        txt(' situated at '),
        fld('f_project'),
        txt(' vide Sub-Lease Deed / Allotment dated '),
        fld('f_deed_date'),
        txt(' duly registered/issued in my favour by '),
        fld('f_builder'),
        txt(' ("Company").'),
      ]),
      clauseNode('c2', 2, [
        txt('That I intend to sell / have sold my Unit No. '),
        fld('f_unit'),
        txt(' to '),
        fld('f_buyer'),
        txt(', S/W/D/o '),
        fld('f_buyer_parent'),
        txt(', from whom I have received part/full payment as per Agreement to Sell dated '),
        fld('f_ats_date'),
        txt('.'),
      ]),
      clauseNode('c3', 3, [
        txt(
          'I declare that henceforth I shall have no claim, right, title, interest, or lien over the said Unit. I have resolved all disputes, if any, with the Company/Maintenance Agency and waive all monetary claims against them in relation to the said Unit.'
        ),
      ]),
      clauseNode('c4', 4, [
        txt('I undertake to clear all outstanding dues and applicable administrative charges under Company policy regarding the transfer of Unit No. '),
        fld('f_unit'),
        txt('.'),
      ]),
      clauseNode('c5', 5, [
        txt('I have no objection if the Company/Maintenance Agency removes my name from its records and records the name of '),
        fld('f_buyer'),
        txt(' as new allottee(s)/purchaser(s).'),
      ]),
      clauseNode('c6', 6, [
        txt(
          'I declare that I have not violated any provision of law nor created any third-party interest in the said Unit, and I hereby indemnify and keep indemnified the Company against any liability, duty, penalty, loss, or damage arising in this regard.'
        ),
      ]),
      clauseNode('c7', 7, [
        txt(
          'I declare that the facts stated above are true and correct and nothing has been concealed. I indemnify the Company/Maintenance Agency against any loss, penalty, or legal injury including those arising under the Indian Stamp Act.'
        ),
      ]),
      paraNode([txt('Signed this Declaration / Indemnity Bond on the date above mentioned.')]),
      sigNode(['Executant (Seller) Signature', 'Witness Signature']),
    ],
  },
};

const BUYER_INDEMNITY_EN_TEMPLATE: Template = {
  id: 'tpl-buyer-indemnity-en',
  name: 'Buyer Declaration / Indemnity Bond (English)',
  lang: 'en',
  type: 'sale',
  builtIn: true,
  fields: [
    makeField('f_place', 'custom', 'Execution Place', 'text'),
    makeField('f_date', 'agreement_date', 'Execution Date', 'date'),
    makeField('f_buyer', 'buyer', 'Purchaser / Buyer Name(s)', 'name'),
    makeField('f_buyer_parent', 'custom', 'Purchaser S/W/D/o', 'name'),
    makeField('f_buyer_addr', 'custom', 'Purchaser Address', 'address'),
    makeField('f_unit', 'custom', 'Unit No.', 'text'),
    makeField('f_project', 'property_address', 'Complex / Project Name & Address', 'address'),
    makeField('f_builder', 'custom', 'Builder / Developer Name & Office', 'text'),
  ],
  content: {
    type: 'doc',
    content: [
      paraNode(
        [txt('[To be executed & notarized on Rs. 100/- Stamp Paper and signed by each Purchaser]')],
        'center'
      ),
      headingNode(1, 'DECLARATION / INDEMNITY BOND', 'center'),
      paraNode([
        txt('This Declaration / Indemnity Bond is executed at '),
        fld('f_place'),
        txt(' on this '),
        fld('f_date', 'date_long'),
        txt(' by '),
        fld('f_buyer'),
        txt(', S/W/D/o '),
        fld('f_buyer_parent'),
        txt(', R/o '),
        fld('f_buyer_addr'),
        txt('.'),
      ]),
      clauseNode('c1', 1, [
        txt('I/We declare that I/We intend to purchase / have purchased Unit bearing No. '),
        fld('f_unit'),
        txt(' in the complex named '),
        fld('f_project'),
        txt(' developed and constructed by '),
        fld('f_builder'),
        txt(' ("the Company").'),
      ]),
      clauseNode('c2', 2, [
        txt('That I/We have made a physical inspection of Unit No. '),
        fld('f_unit'),
        txt(' and the entire Complex and am/are fully satisfied with the quality of construction work, fittings, fixtures, and facilities provided.'),
      ]),
      clauseNode('c3', 3, [
        txt(
          'That the consideration agreed/paid to the previous owner(s) was negotiated on an "as is where is" basis after inspecting actual existing fittings, fixtures, and finishing of the Unit.'
        ),
      ]),
      clauseNode('c4', 4, [
        txt(
          'That I/We shall complete all formalities required by the Maintenance Agency, sign the maintenance agreement, and pay all maintenance charges, electricity, and monthly consumption bills in time, failing which the Maintenance Agency may disconnect essential services such as water and electricity.'
        ),
      ]),
      clauseNode('c5', 5, [
        txt('That I/We agree to abide by the terms of the allotment letter and possession letter of the previous owner(s) in respect of Unit No. '),
        fld('f_unit'),
        txt(' and all rules framed by the Maintenance Agency.'),
      ]),
      clauseNode('c6', 6, [
        txt(
          'That I/We shall maintain the Unit from my/our own resources and shall not tamper with the RCC structure, electrical points, wiring, flooring, waterproofing, or facade of the premises.'
        ),
      ]),
      clauseNode('c7', 7, [
        txt(
          'That I/We shall pay all Government/local body levies, fees, and charges demanded in respect of the Unit or Complex on a pro-rata basis and shall abide by the applicable Apartment Ownership Act and rules made thereunder.'
        ),
      ]),
      clauseNode('c8', 8, [
        txt(
          'I/We declare that the facts mentioned above are true and correct and indemnify the Company/Maintenance Agency against any loss, damage, penalty, or legal injury including those arising under the Indian Stamp Act.'
        ),
      ]),
      paraNode([txt('Signed this Declaration / Indemnity Bond on the day above mentioned.')]),
      sigNode(['Executant (Purchaser) Signature', 'Witness Signature']),
    ],
  },
};

const TRANSFER_CHECKLIST_EN_TEMPLATE: Template = {
  id: 'tpl-transfer-checklist-en',
  name: 'Property Transfer Document Check-List (English)',
  lang: 'en',
  type: 'other',
  builtIn: true,
  fields: [
    makeField('f_reg', 'custom', 'Registration No.', 'text'),
    makeField('f_unit', 'custom', 'Unit No.', 'text'),
    makeField('f_builder', 'custom', 'Builder / Authority Name', 'text'),
    makeField('f_seller', 'seller', 'Seller Name', 'name'),
    makeField('f_buyer', 'buyer', 'Buyer Name', 'name'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'DOCUMENTS CHECK-LIST FOR TRANSFER PROCESS', 'center'),
      paraNode([
        txt('Reg. No.: '),
        fld('f_reg'),
        txt('   |   Unit No.: '),
        fld('f_unit'),
        txt('\nBuilder / Society: '),
        fld('f_builder'),
        txt('\nSeller: '),
        fld('f_seller'),
        txt('   |   Buyer: '),
        fld('f_buyer'),
      ]),
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [paraNode([txt('PARTICULARS')])] },
              { type: 'tableHeader', content: [paraNode([txt('STATUS / REMARKS')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('A1. Seller: Request Letter for Ownership Transfer (Annexure-I)')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('A2. Seller: Copy of Agreement to Sell & Registered Sale / Sub-Lease Deed')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('A3. Seller: Transfer Memorandum Form signed by Buyer & Seller')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('A4. Seller: Bank/NBFC Mortgage Vacation NOC & Statement (if mortgaged)')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('A5. Seller: Notarized Indemnity Bond on Rs. 100/- Stamp Paper')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('A6. Seller: POA Validation Affidavit (if executed by POA holder)')])] },
              { type: 'tableCell', content: [paraNode([txt('N/A / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('A7. Seller: Maintenance NOC from Facility & Admin Fee Receipt')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('B1. Buyer: Self-Attested PAN Card, Aadhaar & Address Proof')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('B2. Buyer: Loan Sanction Letter (if Unit is financed)')])] },
              { type: 'tableCell', content: [paraNode([txt('N/A / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('B3. Buyer: Notarized Indemnity Bond on Rs. 100/- Stamp Paper')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [paraNode([txt('B4. Buyer: Rs. 100/- E-Stamp Paper for Maintenance Agreement')])] },
              { type: 'tableCell', content: [paraNode([txt('Pending / Verified')])] },
            ],
          },
        ],
      },
      sigNode(['Checked By', 'Verified By']),
    ],
  },
};

const BAYANA_RECEIPT_EN_TEMPLATE: Template = {
  id: 'tpl-bayana-receipt-en',
  name: 'Bayana / Earnest Money Receipt (English)',
  lang: 'en',
  type: 'sale',
  builtIn: true,
  fields: [
    makeField('f_date', 'agreement_date', 'Receipt Date', 'date'),
    makeField('f_place', 'custom', 'Execution Place', 'text'),
    makeField('f_seller', 'seller', 'Seller Name', 'name'),
    makeField('f_seller_addr', 'custom', 'Seller Address', 'address'),
    makeField('f_buyer', 'buyer', 'Buyer Name', 'name'),
    makeField('f_buyer_addr', 'custom', 'Buyer Address', 'address'),
    makeField('f_property', 'property_address', 'Property Description', 'address'),
    makeField('f_price', 'sale_price', 'Total Sale Consideration', 'amount'),
    makeField('f_advance', 'advance', 'Bayana / Token Received', 'amount'),
    makeField('f_mode', 'custom', 'Payment Mode & Ref No.', 'text'),
    makeField('f_end', 'end_date', 'Registry / Balance Due Date', 'date'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'BAYANA / EARNEST MONEY RECEIPT', 'center'),
      paraNode([
        txt('Executed at '),
        fld('f_place'),
        txt(' on '),
        fld('f_date', 'date_long'),
        txt('.'),
      ]),
      paraNode([
        txt('I, '),
        fld('f_seller'),
        txt(', R/o '),
        fld('f_seller_addr'),
        txt(' ("Seller"), hereby acknowledge having received a sum of Rs. '),
        fld('f_advance'),
        txt('/- (Rupees '),
        fld('f_advance', 'words'),
        txt(') via '),
        fld('f_mode'),
        txt(' from '),
        fld('f_buyer'),
        txt(', R/o '),
        fld('f_buyer_addr'),
        txt(' ("Buyer"), towards Bayana / Earnest Money for the sale of Property: '),
        fld('f_property'),
        txt('.'),
      ]),
      kvTable([
        ['Total Agreed Sale Price', [txt('Rs. '), fld('f_price'), txt('/- ('), fld('f_price', 'words'), txt(')')]],
        ['Bayana / Advance Paid', [txt('Rs. '), fld('f_advance'), txt('/- ('), fld('f_advance', 'words'), txt(')')]],
        ['Payment Reference', [fld('f_mode')]],
        ['Balance / Registry Due By', [fld('f_end', 'date_long')]],
      ]),
      clauseNode('c1', 1, [
        txt('That the balance sale consideration shall be paid by the Buyer on or before '),
        fld('f_end', 'date_long'),
        txt(' at the time of execution and registration of Sale Deed / Transfer Deed.'),
      ]),
      clauseNode('c2', 2, [
        txt('That the Seller confirms the Property is free from all prior mortgages, liens, disputes, and attachments, and shall clear all dues up to the date of possession/transfer.'),
      ]),
      clauseNode('c3', 3, [
        txt('That if the Seller backs out from completing the transaction within the stipulated time, the Seller shall refund double the Bayana amount to the Buyer; if the Buyer defaults, the Bayana amount shall stand forfeited.'),
      ]),
      sigNode(['Seller (Recipient) Signature', 'Buyer (Payer) Signature']),
    ],
  },
};

const POSSESSION_LETTER_EN_TEMPLATE: Template = {
  id: 'tpl-possession-letter-en',
  name: 'Possession Handover Letter (English)',
  lang: 'en',
  type: 'other',
  builtIn: true,
  fields: [
    makeField('f_date', 'agreement_date', 'Handover Date', 'date'),
    makeField('f_owner', 'owner', 'Owner / Seller Name', 'name'),
    makeField('f_buyer', 'buyer', 'Buyer / Tenant Name', 'name'),
    makeField('f_property', 'property_address', 'Property / Unit Address', 'address'),
    makeField('f_ref_date', 'start_date', 'Sale / Rent Agreement Date', 'date'),
    makeField('f_keys', 'custom', 'No. of Keys Handed Over', 'text'),
    makeField('f_elec_meter', 'custom', 'Electricity Meter Reading', 'text'),
    makeField('f_water_meter', 'custom', 'Water Meter Reading', 'text'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'POSSESSION HANDOVER LETTER', 'center'),
      paraNode([txt('Date: '), fld('f_date', 'date_long')]),
      paraNode([
        txt('I, '),
        fld('f_owner'),
        txt(', have today handed over vacant, peaceful, and physical possession of Property / Unit situated at '),
        fld('f_property'),
        txt(' to '),
        fld('f_buyer'),
        txt(' pursuant to Agreement dated '),
        fld('f_ref_date', 'date_long'),
        txt('.'),
      ]),
      kvTable([
        ['Keys & Access Cards Handed Over', [fld('f_keys')]],
        ['Electricity Meter Reading', [fld('f_elec_meter')]],
        ['Water Meter Reading', [fld('f_water_meter')]],
      ]),
      clauseNode('c1', 1, [
        txt('The Buyer/Occupant has physically inspected the said Property including doors, locks, sanitary, and electrical fittings and taken possession in satisfactory condition.'),
      ]),
      clauseNode('c2', 2, [
        txt('All electricity, water, and maintenance dues up to '),
        fld('f_date', 'date_long'),
        txt(' have been cleared by the Owner/Seller. Future charges from this date onward shall be borne by '),
        fld('f_buyer'),
        txt('.'),
      ]),
      sigNode(['Handed Over By (Owner / Seller)', 'Taken Over By (Buyer / Occupant)']),
    ],
  },
};

const LANDLORD_NOC_EN_TEMPLATE: Template = {
  id: 'tpl-landlord-noc-en',
  name: 'Property / Address NOC Certificate (English)',
  lang: 'en',
  type: 'other',
  builtIn: true,
  fields: [
    makeField('f_date', 'agreement_date', 'Issue Date', 'date'),
    makeField('f_owner', 'owner', 'Property Owner Name', 'name'),
    makeField('f_owner_parent', 'custom', 'Owner S/W/D/o', 'name'),
    makeField('f_owner_addr', 'custom', 'Owner Residential Address', 'address'),
    makeField('f_property', 'property_address', 'Property / Premises Address', 'address'),
    makeField('f_applicant', 'tenant', 'Applicant / Business Name', 'name'),
    makeField('f_purpose', 'custom', 'Purpose (e.g., GST / Electricity / Office)', 'text'),
  ],
  content: {
    type: 'doc',
    content: [
      headingNode(1, 'NO OBJECTION CERTIFICATE', 'center'),
      paraNode([txt('Date: '), fld('f_date', 'date_long')]),
      paraNode([txt('TO WHOMSOEVER IT MAY CONCERN')], 'center'),
      clauseNode('c1', 1, [
        txt('I, '),
        fld('f_owner'),
        txt(', S/W/D/o '),
        fld('f_owner_parent'),
        txt(', R/o '),
        fld('f_owner_addr'),
        txt(', do hereby state that I am the lawful owner/allottee of the premises situated at '),
        fld('f_property'),
        txt('.'),
      ]),
      clauseNode('c2', 2, [
        txt('I have no objection if '),
        fld('f_applicant'),
        txt(' uses the above-mentioned premises address for '),
        fld('f_purpose'),
        txt(' in accordance with applicable laws and society/authority rules.'),
      ]),
      clauseNode('c3', 3, [
        txt('This No Objection Certificate is issued solely for '),
        fld('f_purpose'),
        txt(' and does not create any ownership or permanent tenancy right other than as expressly agreed in writing.'),
      ]),
      sigNode(['Property Owner Signature', 'Applicant Signature']),
    ],
  },
};

const PROPERTY_AFFIDAVIT_EN_TEMPLATE: Template = {
  id: 'tpl-property-affidavit-en',
  name: 'Property / POA Validation Affidavit (English)',
  lang: 'en',
  type: 'other',
  builtIn: true,
  fields: [
    makeField('f_place', 'custom', 'Execution Place', 'text'),
    makeField('f_date', 'agreement_date', 'Execution Date', 'date'),
    makeField('f_deponent', 'seller', 'Deponent Name', 'name'),
    makeField('f_deponent_parent', 'custom', 'Deponent S/W/D/o', 'name'),
    makeField('f_deponent_addr', 'custom', 'Deponent Address', 'address'),
    makeField('f_property', 'property_address', 'Property / Unit Details', 'address'),
    makeField('f_authority', 'custom', 'Authority / Builder Name', 'text'),
    makeField('f_subject', 'custom', 'Subject / POA Reference Details', 'text'),
  ],
  content: {
    type: 'doc',
    content: [
      paraNode([txt('[To be executed on Non-Judicial Stamp Paper & Notarized]')], 'center'),
      headingNode(1, 'AFFIDAVIT / UNDERTAKING', 'center'),
      paraNode([
        txt('I, '),
        fld('f_deponent'),
        txt(', S/W/D/o '),
        fld('f_deponent_parent'),
        txt(', R/o '),
        fld('f_deponent_addr'),
        txt(', do hereby solemnly affirm and declare as under:'),
      ]),
      clauseNode('c1', 1, [
        txt('That I am the lawful owner / authorised signatory / Power of Attorney holder in respect of Property '),
        fld('f_property'),
        txt(' registered with / allotted by '),
        fld('f_authority'),
        txt('.'),
      ]),
      clauseNode('c2', 2, [
        txt('That regarding '),
        fld('f_subject'),
        txt(', all documents submitted are genuine, valid, subsisting, and have not been revoked, cancelled, or challenged in any court of law.'),
      ]),
      clauseNode('c3', 3, [
        txt('That the said Property is free from any undisclosed litigation or third-party claim, and I undertake to indemnify '),
        fld('f_authority'),
        txt(' against any loss or claim arising from reliance on this Affidavit.'),
      ]),
      paraNode([
        txt('VERIFICATION: Verified at '),
        fld('f_place'),
        txt(' on '),
        fld('f_date', 'date_long'),
        txt(' that the contents of paragraphs 1 to 3 above are true and correct to the best of my knowledge and belief.'),
      ]),
      sigNode(['Deponent Signature', 'Identified / Witness Signature']),
    ],
  },
};

export const BUILT_IN_TEMPLATES: Template[] = [
  RENT_HI_TEMPLATE,
  RENT_EN_TEMPLATE,
  SALE_EN_TEMPLATE,
  SALE_HI_TEMPLATE,
  LEAVE_LICENCE_EN_TEMPLATE,
  TRANSFER_NOC_EN_TEMPLATE,
  SELLER_INDEMNITY_EN_TEMPLATE,
  BUYER_INDEMNITY_EN_TEMPLATE,
  TRANSFER_CHECKLIST_EN_TEMPLATE,
  BAYANA_RECEIPT_EN_TEMPLATE,
  POSSESSION_LETTER_EN_TEMPLATE,
  LANDLORD_NOC_EN_TEMPLATE,
  PROPERTY_AFFIDAVIT_EN_TEMPLATE,
];

/**
 * Returns a populated Section 7 Hindi Rent Agreement document for /dev/pdf-test and unit tests.
 */
export function createSection7SampleDoc(): { content: TiptapJSON; fields: Field[] } {
  const fields = buildHindiRentFields(
    {
      owner: 'सुरेश गुप्ता',
      tenant: 'राहुल शर्मा',
      property_address: 'मकान नं. 45, विकास नगर, लखनऊ',
      monthly_rent: '12000',
      security_deposit: '40000',
      start_date: '2027-01-01',
      end_date: '2027-11-30',
      rent_due_day: '5',
      notice_period: 'एक माह',
      annual_increment: '5',
      agreement_date: '2026-12-28',
    },
    true
  );

  return {
    content: buildHindiRentContent({ includeSampleLocationAndParentage: true }),
    fields,
  };
}
