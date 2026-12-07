/**
 * Ordinary English words, plus everyday business and tech words (M5.1
 * design §4). A company name made only of these ("Linear", "Notion",
 * "Bright Data") is a "common name": a homepage showing it could belong to
 * anyone, so Striker doesn't look for its website. Lower case, one word
 * each. Not exhaustive on purpose; it's a safety net, and the user can
 * always type a website.
 */
const WORDS = `
a about above across act action active add after again age agent air all alpha alto amber ample anchor and angel angle animal answer ant
any apex apple april arc arch area arm army arrow art ask atlas atom august aura auto autumn avenue away axis baby back badge bake balance
ball band bank bar base basic basin bay beach beacon beam bear beat beauty bee bell belt bench best beta better big bird birch black blade
blank blaze blend bliss block bloom blue board boat body bold bolt bond bone book boost boot border boss both bottle box brain branch brand
brave bread break breeze brick bridge brief bright bring broad brook brother brown brush buck build bull burst bus bush busy butter button
buy buzz cabin cable cake call calm camera camp can candle canvas canyon cap capital captain car card care cargo carry case cash castle cat
catch cedar cell center central chain chair chalk champion change chapter charge charm chart chase check cherry chess chief child chip choice
circle city civic claim class clay clean clear clever click cliff climb clock close cloth cloud clover club coach coal coast coat code coin
cold collect color comet common company compass complete cook cool copper copy coral core corn corner cost cotton count country course court
cover craft crane create credit creek crest crew crisp cross crown crystal cube cup curious current curve custom cut cycle daily dash data
date dawn day deal dear deep deer delta den desert design desk detail dial diamond digit direct dish dive do dock doctor dog dollar door
dot double dove down draft dragon draw dream dress drift drink drive drop drum dune dust each eager eagle early earth east easy echo edge
egg eight elastic electric element elm ember empire end energy engine enter epic equal escape even event ever every exact expert eye fable
face fact fair faith falcon fall family fan far farm fast father feather feel fellow fence fern field fifth figure fill film final find fine
finger fire firm first fish fit five fix flag flame flash flat fleet flight flint flock flood floor flow flower fly focus fog fold folk follow
food foot force forest forge form fort forth fortune forward found fountain four fox frame free fresh friend frog front frost fruit fuel full
fun fund future gain galaxy game garden gate gather gear gem general gentle giant gift glacier glad glass globe glow go goal gold golden good
grace grain grand graph grass gravity gray great green grid grip ground group grove grow guard guide gulf habit hall hand happy harbor hard
harmony harvest hat haven hawk head health heart heat height helix help hero hidden high hill hint hive hold hole holiday hollow home honest
honey hook hope horizon horn horse host hot hour house hub human humble hunt idea ignite image impact index inner insight iron island ivy
jade jar jet jewel job join joint journey joy judge juice jump june junior jungle just keen keep kernel key kind king kit kite knot know
lab label labs lake lamp land lane language large laser last late launch lava law layer lead leaf lean leap learn left legend lemon level
lever liberty library life lift light lily lime line linear link lion liquid list little live local lock lodge logic long loop lotus loud
love loyal luck lucky lunar machine magic magnet main major make maker maple map marble march marine mark market marsh mass master match
matter maze meadow mean measure medal media meet melody member memory mental mentor merit mesa metal method metro middle mile mill mind
mine mint minute mirror mission mist mix mode model modern moment money monkey month moon more morning mosaic moss mother motion motor
mount mountain mouse move much music name native nature navy near neat needle nest net network new news next nice night nimble nine
noble node noise north note notion nova number oak oasis ocean odd offer office olive omega one onyx open option orange orbit orchard
order origin other otter outer oval over owl own pace pack page paint pair palm panda panel paper parade park part party pass past path
patch peace peak pearl pebble pen people pepper perfect pilot pine pink pioneer pixel place plain plan planet plant plate play plaza
plot plus pocket poem point polar pond pool port post pound power prairie press prime print prism prize pro probe proof proper pulse
pure purple push quantum quarter queen quest quick quiet quill rabbit race radar radio rail rain rainbow raise ranch range rapid rare
raven ray reach ready real realm reason record red reef relay relief remote rest rich ride ridge right ring ripple rise river road robin
rock rocket roll roof room root rope rose round route row royal ruby rule run rush safe sage sail salt same sand save scale scene school
scope score scout sea seal season second secret seed select sense serve set seven shade shadow shape share sharp shell shelter shield
shift shine ship shore short side sight signal silent silk silver simple single sister six sketch sky slate sleep slice slope small
smart smile smooth snap snow social soft soil solar solid solo solution song sound source south space spark speak special speed sphere
spice spider spin spirit split spoke spot spring spruce square stable stack stage stamp stand star start state station steady steam
steel stem step stick still stone storm story straight stream street strong studio style sugar summer summit sun sunny super supply sure
surf swan sweet swift switch symbol table tail tale talent tall target task taste tea team teal tech ten tent test theory thing think
third thread three thrive thunder tide tiger tile timber time tiny title today token tone tool top torch total touch tower town track
trade trail train travel tree trek trend tribe trip true trust truth tulip tune turn twin two type ultra umbrella union unit unity up
urban use valley value vapor vault vector velvet venture verse vertex vessel view village vine violet vision vista vital vivid voice
volt voyage wagon walk wall wander warm watch water wave way wealth weather web well west whale wheat wheel white whole wide wild willow
win wind window wing winter wire wise wish wolf wonder wood word work world worth yard year yellow yes young zen zero zest zinc zone
agency analytics app apps bio capital cloud cloudy commerce compute consulting creative design dev devices digital dynamics engineering
enterprises finance financial global group health holdings industries innovation innovations insights interactive international
logistics management marketing medical mobile online partners platform platforms products research resources robotics security
services software solutions studios systems technologies technology therapeutics tools ventures works
`;

export const COMMON_WORDS: ReadonlySet<string> = new Set(WORDS.split(/\s+/).filter(Boolean));
