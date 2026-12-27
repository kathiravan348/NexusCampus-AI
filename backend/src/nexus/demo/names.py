"""Common Tamil first names, in English letters and in Tamil script (NEX-888).

Most people in Tamil Nadu carry the first letter of their father's name instead of a surname: the son Karthik of
Murugesan is "M. Karthik". Names are combined at random; no list of real people is used.
"""

import unicodedata
from typing import NamedTuple


class Name(NamedTuple):
    latin: str
    tamil: str


def _names(text: str) -> tuple[Name, ...]:
    return tuple(Name(*pair.split("|")) for pair in text.split())


BOYS = _names(
    "Karthik|கார்த்திக் Arun|அருண் Vignesh|விக்னேஷ் Praveen|பிரவீன் Dinesh|தினேஷ் Surya|சூர்யா Ashwin|அஷ்வின் "
    "Hariharan|ஹரிஹரன் Gokul|கோகுல் Sanjay|சஞ்சய் Naveen|நவீன் Mohan|மோகன் Vishnu|விஷ்ணு Kavin|கவின் "
    "Yuvan|யுவன் Pranav|பிரணவ் Rithik|ரித்திக் Sudharsan|சுதர்சன் Tharun|தருண் Nithish|நிதிஷ் Kishore|கிஷோர் "
    "Tamilselvan|தமிழ்செல்வன் Ezhilan|எழிலன் Iniyan|இனியன் Mugilan|முகிலன் Kathir|கதிர் Aravind|அரவிந்த் "
    "Santhosh|சந்தோஷ் Bharath|பரத் Manikandan|மணிகண்டன் Sabari|சபரி Vetrivel|வெற்றிவேல் Anbu|அன்பு Raghul|ராகுல் "
    "Jeeva|ஜீவா Akash|ஆகாஷ் Deepak|தீபக் Guhan|குகன் Lokesh|லோகேஷ் Madhavan|மாதவன் Nandha|நந்தா"
)
GIRLS = _names(
    "Priya|பிரியா Kavya|காவ்யா Divya|திவ்யா Nivetha|நிவேதா Swathi|சுவாதி Harini|ஹரிணி Keerthana|கீர்த்தனா "
    "Dharshini|தர்ஷினி Yazhini|யாழினி Oviya|ஓவியா Kayal|கயல் Nila|நிலா Thamarai|தாமரை Abinaya|அபிநயா "
    "Sowmya|சௌம்யா Janani|ஜனனி Lavanya|லாவண்யா Meenakshi|மீனாட்சி Pavithra|பவித்ரா Ranjani|ரஞ்சனி "
    "Sangeetha|சங்கீதா Shalini|ஷாலினி Subiksha|சுபிக்ஷா Tamilselvi|தமிழ்செல்வி Kanimozhi|கனிமொழி Iniya|இனியா "
    "Deepika|தீபிகா Gayathri|காயத்ரி Aishwarya|ஐஸ்வர்யா Bhuvana|புவனா Indhu|இந்து Madhumitha|மதுமிதா "
    "Nandhini|நந்தினி Poorani|பூரணி Sahana|சஹானா Vaishnavi|வைஷ்ணவி Varsha|வர்ஷா Ezhil|எழில் Mathi|மதி "
    "Roshini|ரோஷினி Sneha|சினேகா Anitha|அனிதா"
)
MEN = _names(
    "Murugesan|முருகேசன் Selvam|செல்வம் Rajendran|ராஜேந்திரன் Kumar|குமார் Senthil|செந்தில் Ganesan|கணேசன் "
    "Palani|பழனி Saravanan|சரவணன் Balamurugan|பாலமுருகன் Ravi|ரவி Shanmugam|சண்முகம் Pandian|பாண்டியன் "
    "Muthukumar|முத்துக்குமார் Venkatesan|வெங்கடேசன் Subramanian|சுப்பிரமணியன் Chandran|சந்திரன் "
    "Elango|இளங்கோ Kannan|கண்ணன் Natarajan|நடராஜன் Prabhu|பிரபு Raman|ராமன் Sekar|சேகர் Thangaraj|தங்கராஜ் "
    "Velu|வேலு Anandan|ஆனந்தன் Durai|துரை Ilangovan|இளங்கோவன் Jeyakumar|ஜெயக்குமார் Loganathan|லோகநாதன் "
    "Mani|மணி Nagarajan|நாகராஜன் Perumal|பெருமாள் Sivakumar|சிவகுமார் Udhayakumar|உதயகுமார் Vijayan|விஜயன் "
    "Yogeswaran|யோகேஸ்வரன்"
)
WOMEN = _names(
    "Lakshmi|லட்சுமி Selvi|செல்வி Kalaiselvi|கலைச்செல்வி Malathi|மாலதி Vijaya|விஜயா Revathi|ரேவதி "
    "Santhi|சாந்தி Usha|உஷா Geetha|கீதா Uma|உமா Vasanthi|வசந்தி Parvathi|பார்வதி Saroja|சரோஜா Kavitha|கவிதா "
    "Sumathi|சுமதி Amutha|அமுதா Chitra|சித்ரா Devi|தேவி Eswari|ஈஸ்வரி Gomathi|கோமதி Hema|ஹேமா Indira|இந்திரா "
    "Jeyanthi|ஜெயந்தி Kala|கலா Latha|லதா Mallika|மல்லிகா Nirmala|நிர்மலா Poongodi|பூங்கொடி Rani|ராணி "
    "Sudha|சுதா Thenmozhi|தேன்மொழி Valli|வள்ளி Yamuna|யமுனா Banumathi|பானுமதி Rajeswari|ராஜேஸ்வரி Padma|பத்மா"
)
#: Areas that exist in many Tamil Nadu towns; house numbers are random and the postal code ends in 000.
STREETS = (
    "Gandhi Street",
    "Kamarajar Salai",
    "Bharathiyar Street",
    "Nehru Nagar 2nd Street",
    "Anna Nagar Main Road",
    "Thiruvalluvar Street",
    "Pillaiyar Koil Street",
    "Market Road",
    "Railway Colony",
    "Mariamman Koil Street",
    "East Car Street",
    "Bypass Road",
)


def tamil_initial(name: str) -> str:
    """The first letter with its vowel sign: `மு` of `முருகேசன்`."""
    end = 1
    while end < len(name) and unicodedata.category(name[end]) in ("Mn", "Mc"):
        end += 1
    return name[:end]


def with_initial(name: Name, father: Name, *, tamil: bool = False) -> str:
    if tamil:
        return f"{tamil_initial(father.tamil)}. {name.tamil}"
    return f"{father.latin[0]}. {name.latin}"
