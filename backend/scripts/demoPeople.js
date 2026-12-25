// The people in the demo data. All of them are fictional. The order is fixed, so every run of the
// seed gives the same person the same roll number. Emails use .example, a domain that can never exist.

const DOMAIN = 'campusattend.example';
const emailOf = (fullName) => `${fullName.toLowerCase().replaceAll(' ', '.')}@${DOMAIN}`;
const person = (fullName, details) => ({ fullName, email: emailOf(fullName), ...details });

const admin = person('Meenakshi Raghavan');

const faculty = [
  person('Vasudha Kulkarni', { code: 'F001', department: 'CSE', designation: 'Professor', isHod: true }),
  person('Debashish Mukhopadhyay', { code: 'F002', department: 'ECE', designation: 'Professor', isHod: true }),
  person('Manjit Dhaliwal', { code: 'F003', department: 'ME', designation: 'Professor', isHod: true }),
  person('Nandini Krishnamurthy', { code: 'F004', department: 'CSE', designation: 'Associate Professor' }),
  person('Imtiyaz Khatri', { code: 'F005', department: 'CSE', designation: 'Assistant Professor' }),
  person('Rohini Bhattacharjee', { code: 'F006', department: 'ECE', designation: 'Assistant Professor' }),
  person('Philip Varghese', { code: 'F007', department: 'ME', designation: 'Assistant Professor' }),
  person('Lalrinpuii Ralte', { code: 'F008', department: 'ECE', designation: 'Assistant Professor', mustChangePassword: true }),
];

// Eleven per batch: CSE second year, CSE first year, then ECE and ME in the same order.
const students = [
  'Aarav Sharma', 'Sneha Reddy', 'Karthik Subramanian', 'Ananya Banerjee', 'Mohammed Irfan', 'Harpreet Kaur',
  'Joseph Mathew', 'Priya Deshmukh', 'Tenzin Lepcha', 'Bhavana Hegde', 'Rituraj Baruah',
  'Ishita Chaturvedi', 'Vignesh Palaniappan', 'Zoya Siddiqui', 'Devansh Trivedi', 'Lakshmi Namboothiri', 'Simranjeet Gill',
  'Abhinav Mohapatra', 'Rhea Fernandes', 'Nitesh Choudhary', 'Keerthana Murugan', 'Arindam Chakraborty',
  'Pallavi Bisht', 'Yashwant Gaikwad', 'Ayesha Ansari', 'Pranav Naidu', 'Linthoi Ningthoujam', 'Siddharth Kamat',
  'Meghna Dasgupta', 'Akash Yadav', 'Divya Shetty', 'Stephen Lyngdoh', 'Kavya Nambiar',
  'Rohan Wadekar', 'Nazia Mirza', 'Tushar Agarwal', 'Anjali Thakur', 'Balaji Venkatesan', 'Jaspreet Sandhu',
  'Paromita Ghosh', 'Harshal Solanki', 'Teresa Kuruvilla', 'Manoj Rathore', 'Swathi Gowda',
  'Zubair Shaikh', 'Nikita Joshi', 'Chandan Sahoo', 'Deepika Rawat', 'Aditya Kelkar', 'Fathima Basheer',
  'Gautam Dwivedi', 'Revathi Sundaram', 'Kunal Saxena', 'Dolma Bhutia', 'Vivek Pillai',
  'Trisha Sengupta', 'Omkar Jadhav', 'Sana Farooqui', 'Naveen Chowdary', 'Shreya Pandey', 'Jatin Malhotra',
  'Aparna Warrier', 'Himanshu Rajput', 'Mary Kharkongor', 'Parth Vaghela', 'Gayathri Ranganathan',
].map((fullName) => person(fullName));

module.exports = { DOMAIN, admin, faculty, students };
