const roleSkills = [
  ["Frontend Developer", ["JavaScript", "HTML", "CSS", "React", "TypeScript"]],
  ["Backend Developer", ["Python", "SQL", "REST APIs", "Docker", "PostgreSQL"]],
  ["Java Developer", ["Java", "SQL", "Spring Boot", "REST APIs", "Git"]],
  ["Full Stack Developer", ["JavaScript", "React", "Node.js", "SQL", "Git"]],
  ["Data Analyst", ["Excel", "SQL", "Python", "Power BI", "Tableau"]],
  ["Business Analyst", ["Excel", "SQL", "Power BI", "Business Requirements", "Process Mapping"]],
  ["Data Engineer", ["Python", "SQL", "Apache Spark", "Airflow", "ETL"]],
  ["Machine Learning Engineer", ["Python", "Pandas", "Scikit-learn", "PyTorch", "Machine Learning"]],
  ["QA Engineer", ["Manual Testing", "Test Cases", "Selenium", "Postman", "SQL"]],
  ["DevOps Engineer", ["Linux", "Docker", "Kubernetes", "AWS", "CI/CD"]],
  ["UI/UX Designer", ["Figma", "Prototyping", "User Research", "Wireframing", "Usability Testing"]],
  ["Graphic Designer", ["Photoshop", "Illustrator", "Canva", "Typography", "Brand Design"]],
  ["Digital Marketing Associate", ["SEO", "Google Analytics", "Google Ads", "Content Writing", "Social Media"]],
  ["Business Development Associate", ["Sales", "Lead Generation", "Communication", "CRM", "Market Research"]],
  ["Talent Acquisition Associate", ["Recruitment", "Sourcing", "Interviewing", "HR", "Excel"]],
  ["Finance Analyst", ["Excel", "Accounting", "Financial Modeling", "Financial Analysis", "Power BI"]],
  ["Mechanical Design Engineer", ["AutoCAD", "SolidWorks", "CAD", "GD&T", "Simulation"]],
  ["Embedded Systems Engineer", ["C", "Microcontrollers", "Embedded Systems", "Arduino", "PCB Design"]],
  ["Electrical Engineer", ["Circuit Design", "MATLAB", "Electrical Engineering", "Simulink", "AutoCAD"]],
  ["Civil Engineer", ["AutoCAD", "Civil Engineering", "Revit", "Site Supervision", "Estimation"]],
];

const aliases = {
  JavaScript: ["js", "javascript"], React: ["react", "reactjs"], "Node.js": ["node.js", "nodejs"],
  "REST APIs": ["rest api", "rest apis", "restful"], HTML: ["html", "html5"],
  CSS: ["css", "css3"], Excel: ["excel", "ms excel"], "Power BI": ["power bi", "powerbi"],
  "Scikit-learn": ["scikit-learn", "sklearn"], "CI/CD": ["ci/cd", "github actions", "jenkins"],
};

function includesSkill(text, skill) {
  return (aliases[skill] || [skill]).some(term => {
    const pattern = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^\\p{L}\\p{N}+#])${pattern}(?=$|[^\\p{L}\\p{N}+#])`, skill === "C" ? "u" : "iu").test(text);
  });
}

export function identifyRoles(resume, manualSkills = "") {
  const text = `${resume}\n${manualSkills}`;
  const known = [...new Set(roleSkills.flatMap(([, skills]) => skills))].filter(skill => includesSkill(text, skill));
  const matches = roleSkills.map(([title, skills]) => ({
    title, matched: skills.filter(skill => known.includes(skill)), gaps: skills.filter(skill => !known.includes(skill)),
  })).filter(role => role.matched.length >= 2).sort((a, b) => b.matched.length - a.matched.length);
  return {
    skills: known,
    roles: matches.slice(0, 8).map(role => ({
      ...role, kind: role.gaps.length <= 1 ? "Strong match" : "Stretch",
    })),
  };
}

// Embed skills in a shared role space. A vocabulary miss contributes no signal.
const profiles = new Map();
function vector(text) {
  if (profiles.has(text)) return profiles.get(text);
  const skills = identifyRoles(text).skills;
  const weights = roleSkills.map(([, terms]) => terms.filter(t=>skills.includes(t)).length / Math.sqrt(terms.length));
  const length = Math.hypot(...weights) || 1;
  const value = {skills, unit:weights.map(n=>n/length)};
  if (profiles.size >= 256) profiles.clear();
  profiles.set(text,value);
  return value;
}
export function affinity(profile, description) {
  const a = vector(profile), b = vector(description);
  return {
    similarity: a.unit.reduce((sum,x,i)=>sum+x*b.unit[i],0),
    gaps:b.skills.filter(s=>!a.skills.includes(s)),
  };
}
