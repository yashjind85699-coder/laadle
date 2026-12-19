/* Laadle data: 41 priority companies for Yash's CA articleship / industrial training search.
   Scope set by Yash: 35 Best+Good Delhi NCR firms from his MSC industrial-training list
   (industrial training only) plus 6 CA firms (articleship and industrial training both).
   Every careers link below was opened and checked on 18 Dec 2026. verify:
     "ok"     = page opened, is that company's own careers/jobs page
     "found"  = page exists but could not be read without a browser (job portal loads by script)
     "none"   = no careers page found on the company's own website
   auto:true means the GitHub checker has a tested reader for that site. */
globalThis.LAADLE_DATA = {
  updated: "2026-12-18",
  companies: [
    // ---- Best (7) ----
    {id:"de-shaw", logoDomain:"deshaw.com", name:"DE Shaw", city:"Gurgaon", salary:"₹1,25,000", salaryNum:125000, tier:1, types:["it"],
     careers:"https://www.deshawindia.com/careers", verify:"ok", auto:false},
    {id:"citi", logoDomain:"citi.com", name:"Citi", city:"Gurgaon", salary:"₹75,000 / ₹50,000", salaryNum:75000, tier:1, types:["it"],
     careers:"https://jobs.citi.com/search-jobs/India", verify:"ok", auto:true},
    {id:"barclays", logoDomain:"barclays.co.uk", name:"Barclays", city:"Noida / Gurgaon", salary:"₹50,000", salaryNum:50000, tier:1, types:["it"],
     careers:"https://search.jobs.barclays/search-jobs/India", verify:"ok", auto:true},
    {id:"microsoft", logoDomain:"microsoft.com", name:"Microsoft", city:"Gurgaon", salary:"₹50,000", salaryNum:50000, tier:1, types:["it"],
     careers:"https://careers.microsoft.com/v2/global/en/locations/india.html", verify:"ok", auto:false,
     note:"Your list notes: not sure if still hires."},
    {id:"hsbc", logoDomain:"hsbc.com", name:"HSBC", city:"Gurgaon", salary:"₹40,000", salaryNum:40000, tier:1, types:["it"],
     careers:"https://www.hsbc.com/careers/where-we-hire/india", verify:"ok", auto:false},
    {id:"blinkit", logoDomain:"blinkit.com", name:"Blinkit", city:"Gurgaon", salary:"₹35,000", salaryNum:35000, tier:1, types:["it"],
     careers:"https://blinkit.com/careers/", verify:"ok", auto:false,
     careersNote:"Opens Eternal's careers page (Blinkit's parent company)."},
    {id:"airtel", logoDomain:"airtel.in", name:"Airtel", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:1, types:["it"],
     careers:"https://careers.airtel.com", verify:"ok", auto:false},

    // ---- Good (28) ----
    {id:"avery-dennison", logoDomain:"averydennison.com", name:"Avery Dennison", city:"Gurgaon", salary:"₹35,000", salaryNum:35000, tier:2, types:["it"],
     careers:"https://averydennison.com/en/home/careers/overview.html", verify:"ok", auto:false},
    {id:"corning", logoDomain:"corning.com", name:"Corning", city:"Gurgaon", salary:"₹35,000", salaryNum:35000, tier:2, types:["it"],
     careers:"https://corningjobs.corning.com/search/?q=&locationsearch=India", verify:"ok", auto:true},
    {id:"dbs", logoDomain:"dbs.com", name:"DBS Bank", city:"Gurgaon", salary:"₹35,000", salaryNum:35000, tier:2, types:["it"],
     careers:"https://www.dbs.com/careers/default.page", verify:"ok", auto:false},
    {id:"mizuho", logoDomain:"mizuhogroup.com", name:"Mizuho Bank", city:"Gurgaon", salary:"₹35,000", salaryNum:35000, tier:2, types:["it"],
     careers:"https://www.mizuhogroup.com/asia-pacific/careers", verify:"ok", auto:false,
     careersNote:"Asia-Pacific careers hub; India roles are listed there."},
    {id:"aditya-birla-finance", logoDomain:"adityabirlacapital.com", name:"Aditya Birla Finance", city:"Delhi", salary:"₹30,000", salaryNum:30000, tier:2, types:["it"],
     careers:"https://www.adityabirlacapital.com/careers/jobs", verify:"ok", auto:false},
    {id:"consilio", logoDomain:"consilio.com", name:"Consilio", city:"Delhi", salary:"₹30,000", salaryNum:30000, tier:2, types:["it"],
     careers:"https://www.consilio.com/about-consilio/careers", verify:"ok", auto:false,
     careersNote:"Job list opens on their own iCIMS portal."},
    {id:"hdfc", logoDomain:"hdfcbank.com", name:"HDFC Bank", city:"Gurgaon", salary:"₹30,000", salaryNum:30000, tier:2, types:["it"],
     careers:"https://www.hdfc.bank.in/careers", verify:"ok", auto:false},
    {id:"payu", logoDomain:"payu.in", name:"PayU", city:"Gurgaon", salary:"₹30,000", salaryNum:30000, tier:2, types:["it"],
     careers:"https://careers.payu.in/", verify:"ok", auto:false},
    {id:"signify", logoDomain:"signify.com", name:"Signify (Philips Lighting)", city:"Gurgaon", salary:"₹30,000", salaryNum:30000, tier:2, types:["it"],
     careers:"https://www.signify.com/en-in/careers", verify:"ok", auto:false},
    {id:"reckitt", logoDomain:"reckitt.com", name:"Reckitt India", city:"Gurgaon", salary:"₹30,000", salaryNum:30000, tier:2, types:["it"],
     careers:"https://www.reckitt.com/careers/", verify:"ok", auto:false},
    {id:"cardekho", logoDomain:"cardekho.com", name:"CarDekho", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://careers.cardekho.com/", verify:"ok", auto:false},
    {id:"cars24", logoDomain:"cars24.com", name:"Cars24", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://www.cars24.com/careers/", verify:"ok", auto:false},
    {id:"fti", logoDomain:"fticonsulting.com", name:"FTI Consulting", city:"Delhi", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://www.fticonsulting.com/careers", verify:"ok", auto:true},
    {id:"ht", logoDomain:"hindustantimes.com", name:"Hindustan Times", city:"Delhi", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://hindustantimesgroup.com/careers/", verify:"ok", auto:false},
    {id:"ipv", logoDomain:"ipventures.in", name:"Inflection Point Ventures", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://ipventures.in/careers/", verify:"ok", auto:false},
    {id:"indigo", logoDomain:"goindigo.in", name:"InterGlobe Aviation (IndiGo)", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://www.goindigo.in/careers.html", verify:"ok", auto:false},
    {id:"lenskart", logoDomain:"lenskart.com", name:"Lenskart", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://www.lenskart.com/careers-at-lenskart", verify:"ok", auto:true},
    {id:"mobikwik", logoDomain:"mobikwik.com", name:"MobiKwik", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://www.mobikwik.com/careers", verify:"ok", auto:false},
    {id:"pepsico", logoDomain:"pepsico.com", name:"PepsiCo", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://www.pepsicojobs.com/india", verify:"ok", auto:false},
    {id:"schneider", logoDomain:"se.com", name:"Schneider Electric", city:"Gurgaon", salary:"₹25,000", salaryNum:25000, tier:2, types:["it"],
     careers:"https://www.se.com/in/en/about-us/careers/overview/", verify:"ok", auto:false},
    {id:"tata-1mg", logoDomain:"1mg.com", name:"Tata 1mg", city:"Gurgaon", salary:"₹20,000", salaryNum:20000, tier:2, types:["it"],
     careers:"https://www.1mg.com/jobs", verify:"ok", auto:false},
    {id:"dabur", logoDomain:"dabur.com", name:"Dabur India", city:"Gurgaon", salary:"", salaryNum:0, tier:2, types:["it"],
     careers:"https://www.dabur.com/join-us/explore-opportunities", verify:"ok", auto:false},
    {id:"paytm", logoDomain:"paytm.com", name:"Paytm", city:"Noida", salary:"", salaryNum:0, tier:2, types:["it"],
     careers:"https://paytm.com/careers", verify:"ok", auto:true},
    {id:"reliance-met", logoDomain:"metcity.in", name:"Reliance MET", city:"Gurgaon", salary:"", salaryNum:0, tier:2, types:["it"],
     careers:"https://www.metcity.in/career", verify:"ok", auto:false},
    {id:"urban-company", logoDomain:"urbancompany.com", name:"Urban Company", city:"Gurgaon", salary:"", salaryNum:0, tier:2, types:["it"],
     careers:"https://careers.urbancompany.com/", verify:"ok", auto:false},
    {id:"world-bank", logoDomain:"worldbank.org", name:"World Bank", city:"Delhi", salary:"", salaryNum:0, tier:2, types:["it"],
     careers:"https://www.worldbank.org/ext/en/careers", verify:"ok", auto:false},

    // ---- CA firms (6): articleship + industrial training ----
    {id:"deloitte", logoDomain:"deloitte.com", name:"Deloitte", city:"Delhi NCR", salary:"", salaryNum:0, tier:5, types:["articleship","it"],
     careers:"https://southasiacareers.deloitte.com/search/?q=&locationsearch=India", verify:"ok", auto:true},
    {id:"pwc", logoDomain:"pwc.com", name:"PwC", city:"Delhi NCR", salary:"", salaryNum:0, tier:5, types:["articleship","it"],
     careers:"https://www.pwc.in/en/careers.html", verify:"ok", auto:false},
    {id:"ey", logoDomain:"ey.com", name:"EY", city:"Delhi NCR", salary:"", salaryNum:0, tier:5, types:["articleship","it"],
     careers:"https://careers.ey.com/ey/search/?q=&locationsearch=India", verify:"ok", auto:true},
    {id:"kpmg", logoDomain:"kpmg.com", name:"KPMG", city:"Delhi NCR", salary:"", salaryNum:0, tier:5, types:["articleship","it"],
     careers:"https://kpmg.com/in/en/careers.html", verify:"ok", auto:true},
    {id:"grant-thornton", logoDomain:"grantthornton.in", name:"Grant Thornton", city:"Delhi NCR", salary:"", salaryNum:0, tier:5, types:["articleship","it"],
     careers:"https://www.grantthornton.in/en/careers/career-opportunities/", verify:"ok", auto:false},
    {id:"bdo", logoDomain:"bdo.in", name:"BDO", city:"Delhi NCR", salary:"", salaryNum:0, tier:5, types:["articleship","it"],
     careers:"https://www.bdo.in/en-gb/careers/new-job-openings", verify:"ok", auto:true}
  ],
  sources: [
    {id:"icai", name:"ICAI NIRC article vacancy board",
     url:"https://nirc.icai.org/articlevacancy/viewdata.php",
     note:"ICAI's own Northern India Regional Council board for Delhi, Gurgaon, Noida, Faridabad and the rest of the region. It lists article assistant, articleship and industrial training notices from CA firms."}
  ],
  sites: [
    {name:"CA Monk", url:"https://www.camonk.com/", desc:"Community and resources for CA students."},
    {name:"My Student Club", url:"https://www.mystudentclub.com/", desc:"CA student portal."}
  ]
};
